import { timingSafeEqual } from "node:crypto";
import { createServer, type IncomingMessage, type Server, type ServerResponse } from "node:http";
import type { SendJob, SendQueue } from "./queue.js";

/**
 * The local API the Chrome helper polls. Listens on 127.0.0.1 only and needs the shared token. Requests
 * carrying a web-page Origin are refused, so no website open in the same browser can drive it.
 *
 *   GET  /v1/health              -> { ok, paused, queued }
 *   GET  /v1/jobs/next           -> 200 { job } | 204 (header x-blocked-reason when blocked)
 *   POST /v1/jobs/:id/result     <- { ok: boolean, error?: string, detail?: string, dryRun?: boolean, waiting?: boolean }  -> 200 { job }
 *
 * A dry run (the helper found everything but clicked nothing) puts the job back in the queue and pauses
 * sending, so the user can check the result before anything is posted. `waiting` (a DM whose recipient
 * hasn't accepted the connection yet) reschedules the job quietly; only giving up is reported.
 */
export interface ResultInfo {
  dryRun: boolean;
  /** What the helper saw, e.g. 'found the "Comment" button' or "already pending". */
  detail?: string;
}

export function createSendApi(opts: {
  queue: SendQueue;
  token: string;
  onResult?: (job: SendJob, info: ResultInfo) => void | Promise<void>;
}): Server {
  const expected = Buffer.from(`Bearer ${opts.token}`);

  const authorised = (req: IncomingMessage): boolean => {
    const got = Buffer.from(req.headers.authorization ?? "");
    return got.length === expected.length && timingSafeEqual(got, expected);
  };

  const send = (res: ServerResponse, status: number, body?: unknown, headers: Record<string, string> = {}) => {
    res.writeHead(status, { "content-type": "application/json", ...headers });
    res.end(body === undefined ? undefined : JSON.stringify(body));
  };

  const readJson = (req: IncomingMessage): Promise<unknown> =>
    new Promise((resolve, reject) => {
      let raw = "";
      req.on("data", (chunk: Buffer) => {
        raw += chunk;
        if (raw.length > 10_000) reject(new Error("body too large"));
      });
      req.on("end", () => {
        try {
          resolve(raw ? JSON.parse(raw) : {});
        } catch (e) {
          reject(e);
        }
      });
      req.on("error", reject);
    });

  return createServer(async (req, res) => {
    const origin = req.headers.origin;
    if (origin && !origin.startsWith("chrome-extension://")) return send(res, 403, { error: "forbidden origin" });
    if (!authorised(req)) return send(res, 401, { error: "unauthorised" });

    const url = new URL(req.url ?? "/", "http://localhost");
    try {
      if (req.method === "GET" && url.pathname === "/v1/health") {
        const s = opts.queue.summary();
        return send(res, 200, { ok: true, paused: s.paused, queued: s.queued });
      }
      if (req.method === "GET" && url.pathname === "/v1/jobs/next") {
        const job = opts.queue.claimNext();
        if (!job) return send(res, 204, undefined, { "x-blocked-reason": opts.queue.blockedReason() ?? "nothing due" });
        return send(res, 200, { job: { id: job.id, kind: job.kind, targetUrl: job.targetUrl, text: job.text } });
      }
      const m = /^\/v1\/jobs\/(\d+)\/result$/.exec(url.pathname);
      if (req.method === "POST" && m) {
        const body = (await readJson(req)) as { ok?: unknown; error?: unknown; detail?: unknown; dryRun?: unknown; waiting?: unknown };
        if (typeof body.ok !== "boolean") return send(res, 400, { error: "ok must be true or false" });
        const id = Number(m[1]);
        const info: ResultInfo = { dryRun: body.dryRun === true, detail: typeof body.detail === "string" ? body.detail.slice(0, 300) : undefined };
        let job: SendJob | undefined;
        if (body.waiting === true && !body.ok) {
          const deferred = opts.queue.defer(id);
          if (!deferred.job) return send(res, 404, { error: "no such job" });
          if (!deferred.expired) return send(res, 200, { job: deferred.job });
          job = deferred.job;
        } else if (info.dryRun && body.ok) {
          job = opts.queue.requeue(id);
          if (job) opts.queue.setPaused(true);
        } else {
          job = opts.queue.finish(id, body.ok, typeof body.error === "string" ? body.error.slice(0, 500) : undefined);
        }
        if (!job) return send(res, 404, { error: "no such job" });
        try {
          await opts.onResult?.(job, info);
        } catch (err) {
          // The result is already recorded; a failed notification must not make the helper act again.
          console.error("send result notification failed:", err);
        }
        return send(res, 200, { job });
      }
      return send(res, 404, { error: "not found" });
    } catch (err) {
      console.error("send api error:", err);
      return send(res, 500, { error: "server error" });
    }
  });
}
