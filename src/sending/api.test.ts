import type { AddressInfo } from "node:net";
import { afterEach, describe, expect, it } from "vitest";
import { AppState, openDb } from "../db.js";
import { sampleScore, samplePost } from "../leads/fixtures.js";
import { LeadStore } from "../leads/store.js";
import { createSendApi, type ResultInfo } from "./api.js";
import { SendQueue, type SendJob } from "./queue.js";

const TOKEN = "test-token-123";
let close: (() => void) | undefined;
afterEach(() => close?.());

async function setup() {
  const db = openDb(":memory:");
  const store = new LeadStore(db);
  const queue = new SendQueue(db, new AppState(db));
  const results: SendJob[] = [];
  const infos: ResultInfo[] = [];
  const server = createSendApi({
    queue,
    token: TOKEN,
    onResult: (j, info) => {
      results.push(j);
      infos.push(info);
      if (info.detail === "explode") throw new Error("telegram down");
    },
  });
  await new Promise<void>((r) => server.listen(0, "127.0.0.1", r));
  close = () => server.close();
  const base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  const call = (path: string, init: RequestInit = {}, token = TOKEN) =>
    fetch(base + path, { ...init, headers: { authorization: `Bearer ${token}`, "content-type": "application/json", ...init.headers } });
  const leadId = store.createLead({ ...samplePost, authorUrl: "https://www.linkedin.com/in/sam/" }, sampleScore, { comment: "Nice idea", dm: "d" });
  return { queue, store, call, results, infos, lead: store.getLead(leadId)! };
}

describe("send API", () => {
  it("refuses requests without the right token", async () => {
    const { call } = await setup();
    expect((await call("/v1/health", {}, "wrong")).status).toBe(401);
  });

  it("refuses requests from ordinary web pages, even with the token", async () => {
    const { call } = await setup();
    expect((await call("/v1/health", { headers: { origin: "https://evil.example" } })).status).toBe(403);
    expect((await call("/v1/health", { headers: { origin: "chrome-extension://abc" } })).status).toBe(200);
  });

  it("returns 204 with the reason when nothing can be sent", async () => {
    const { call, queue, lead } = await setup();
    let res = await call("/v1/jobs/next");
    expect(res.status).toBe(204);
    expect(res.headers.get("x-blocked-reason")).toBe("nothing due");
    queue.enqueueLead(lead);
    queue.setPaused(true);
    res = await call("/v1/jobs/next");
    expect(res.headers.get("x-blocked-reason")).toBe("paused");
  });

  it("hands out the next job and records the helper's result", async () => {
    const { call, queue, lead, results } = await setup();
    queue.enqueueLead(lead);

    const next = await call("/v1/jobs/next");
    expect(next.status).toBe(200);
    const { job } = (await next.json()) as { job: { id: number; kind: string; targetUrl: string; text: string } };
    expect(job).toEqual({ id: job.id, kind: "comment", targetUrl: lead.post.url, text: "Nice idea" });

    const done = await call(`/v1/jobs/${job.id}/result`, { method: "POST", body: JSON.stringify({ ok: true }) });
    expect(done.status).toBe(200);
    expect(queue.get(job.id)!.status).toBe("sent");
    expect(results.map((r) => [r.id, r.status])).toEqual([[job.id, "sent"]]);
  });

  it("rejects a malformed result and unknown jobs", async () => {
    const { call } = await setup();
    expect((await call("/v1/jobs/1/result", { method: "POST", body: JSON.stringify({ ok: "yes" }) })).status).toBe(400);
    expect((await call("/v1/jobs/999/result", { method: "POST", body: JSON.stringify({ ok: true }) })).status).toBe(404);
  });

  it("puts a dry-run job back in the queue and pauses sending, so nothing counts as sent", async () => {
    const { call, queue, lead, infos } = await setup();
    queue.enqueueLead(lead);
    const { job } = (await (await call("/v1/jobs/next")).json()) as { job: { id: number } };
    const res = await call(`/v1/jobs/${job.id}/result`, { method: "POST", body: JSON.stringify({ ok: true, dryRun: true, detail: "found it" }) });
    expect(res.status).toBe(200);
    expect(queue.get(job.id)!.status).toBe("queued");
    expect(queue.isPaused()).toBe(true);
    expect(infos).toEqual([{ dryRun: true, detail: "found it" }]);
  });

  it("still answers 200 when the Telegram notification fails, so the helper never repeats the action", async () => {
    const { call, queue, lead } = await setup();
    queue.enqueueLead(lead);
    const { job } = (await (await call("/v1/jobs/next")).json()) as { job: { id: number } };
    const res = await call(`/v1/jobs/${job.id}/result`, { method: "POST", body: JSON.stringify({ ok: true, detail: "explode" }) });
    expect(res.status).toBe(200);
    expect(queue.get(job.id)!.status).toBe("sent");
  });

  it("quietly reschedules a DM whose recipient hasn't accepted yet", async () => {
    const { call, queue, store, results } = await setup();
    const id = store.createLead({ ...samplePost, id: "p-dm", url: "https://li/p-dm", authorUrl: "https://www.linkedin.com/in/dee/" }, sampleScore, { comment: "c", dm: "d" });
    queue.enqueueLead(store.getLead(id)!);
    const db = (queue as unknown as { db: { prepare(sql: string): { run(...a: unknown[]): unknown } } }).db;
    db.prepare("UPDATE send_jobs SET status = 'sent' WHERE kind IN ('comment', 'connect')").run();
    db.prepare("UPDATE send_jobs SET not_before = '2000-01-01T00:00:00.000Z' WHERE kind = 'dm'").run();
    const { job } = (await (await call("/v1/jobs/next")).json()) as { job: { id: number; kind: string } };
    expect(job.kind).toBe("dm");
    const res = await call(`/v1/jobs/${job.id}/result`, { method: "POST", body: JSON.stringify({ ok: false, waiting: true, error: "NOT_CONNECTED: x" }) });
    expect(res.status).toBe(200);
    expect(queue.get(job.id)!.status).toBe("queued");
    expect(results).toEqual([]);
  });
});
