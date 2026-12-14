import { randomUUID, timingSafeEqual } from "node:crypto";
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
  office?: { stopped(): boolean; hold(reason: string): void; heartbeat(): void };
  onResult?: (job: SendJob, info: ResultInfo) => void | Promise<void>;
}): Server {
  const expected = Buffer.from(`Bearer ${opts.token}`);
  if (opts.office) opts.queue.enableOffice();
  // One job can be active. Bind browser permissions and results to that individual claim.
  let claim: { id: number; nonce: string; permitted: boolean } | undefined;

  const authorised = (req: IncomingMessage): boolean => {
    const got = Buffer.from(req.headers.authorization ?? "");
    return got.length === expected.length && timingSafeEqual(got, expected);
  };

  const send = (res: ServerResponse, status: number, body?: unknown, headers: Record<string, string> = {}) => {
    res.writeHead(status, { "content-type": "application/json", "cache-control": "no-store", ...headers });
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
        if (opts.office) {
          if (req.headers["x-office-sender"] !== "1") return send(res, 426, { error: "Update the office extension" });
          opts.office.heartbeat();
          if (opts.office.stopped()) return send(res, 204, undefined, { "x-blocked-reason": "paused" });
        }
        const job = opts.queue.claimNext();
        if (!job) return send(res, 204, undefined, { "x-blocked-reason": opts.queue.blockedReason() ?? "nothing due" });
        if (opts.office) claim = { id: job.id, nonce: randomUUID(), permitted: false };
        return send(res, 200, { job: { id: job.id, kind: job.kind, targetUrl: job.targetUrl, text: job.text, claim: claim?.nonce } });
      }
      const permit = /^\/v1\/jobs\/(\d+)\/permit$/.exec(url.pathname);
      if (opts.office && req.method === "POST" && permit) {
        if (!claim || claim.id !== Number(permit[1]) || req.headers["x-office-claim"] !== claim.nonce ||
          opts.office.stopped() || opts.queue.isPaused() || opts.queue.get(claim.id)?.status !== "claimed") {
          return send(res, 409, { error: "stopped or no longer claimed" });
        }
        claim.permitted = true;
        return send(res, 200, { allowed: true });
      }
      const m = /^\/v1\/jobs\/(\d+)\/result$/.exec(url.pathname);
      if (req.method === "POST" && m) {
        const body = (await readJson(req)) as { ok?: unknown; error?: unknown; detail?: unknown; dryRun?: unknown; waiting?: unknown };
        if (!body || typeof body.ok !== "boolean") return send(res, 400, { error: "ok must be true or false" });
        const id = Number(m[1]);
        const info: ResultInfo = { dryRun: body.dryRun === true, detail: typeof body.detail === "string" ? body.detail.slice(0, 300) : undefined };
        let job: SendJob | undefined;
        const error = typeof body.error === "string" ? body.error.slice(0, 500) : undefined;
        if (opts.office) {
          if (!claim || id !== claim.id || req.headers["x-office-claim"] !== claim.nonce ||
            opts.queue.get(id)?.status !== "claimed") return send(res, 409, { error: "claim expired" });
          const permitted = claim.permitted;
          claim = undefined;
          if (!body.ok) {
            if (/^(CHECKPOINT|LIMIT)\b/.test(error ?? "")) {
              opts.queue.setPaused(true);
              opts.office.hold(error!);
              job = permitted ? opts.queue.hold(id, error!) : opts.queue.requeue(id);
              return send(res, 200, { job });
            }
            if (/^(UNCONFIRMED|NO_DIALOG)\b/.test(error ?? "") || (permitted && !/^STOPPED\b/.test(error ?? ""))) {
              return send(res, 200, { job: opts.queue.hold(id, error ?? "Submission not confirmed") });
            }
            if ((body.waiting !== true && /^(STOPPED|Extension error|The LinkedIn page didn't load|The page script returned nothing)/.test(error ?? "")) ||
              opts.office.stopped() || opts.queue.isPaused()) {
              return send(res, 200, { job: opts.queue.requeue(id) });
            }
          }
        }
        if (body.waiting === true && !body.ok) {
          const deferred = opts.queue.defer(id);
          if (!deferred.job) return send(res, 404, { error: "no such job" });
          if (!deferred.expired) return send(res, 200, { job: deferred.job });
          job = deferred.job;
        } else if (info.dryRun && body.ok) {
          job = opts.queue.requeue(id);
          if (job) opts.queue.setPaused(true);
          if (opts.office) {
            opts.office.hold("Dry run complete. Check the extension before starting live outreach.");
            return send(res, 200, { job });
          }
        } else {
          job = opts.queue.finish(id, body.ok, error);
        }
        if (!job) return send(res, 404, { error: "no such job" });
        if (job.status === "held") return send(res, 200, { job });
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
