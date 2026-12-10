import { describe, expect, it } from "vitest";
import { AppState, openDb } from "../db.js";
import { sampleScore, samplePost } from "../leads/fixtures.js";
import { LeadStore } from "../leads/store.js";
import { DEFAULT_LIMITS, SendQueue, type SendLimits } from "./queue.js";

function setup(limits: SendLimits = DEFAULT_LIMITS) {
  const db = openDb(":memory:");
  let now = new Date("2026-12-10T05:00:00Z");
  const store = new LeadStore(db, () => now);
  const queue = new SendQueue(db, new AppState(db), limits, () => now);
  let n = 0;
  const approvedLead = (authorUrl: string | null = "https://www.linkedin.com/in/sam/") => {
    n++;
    const id = store.createLead({ ...samplePost, id: `post-${n}`, url: `https://li/post-${n}`, authorUrl: authorUrl ?? undefined }, sampleScore, {
      comment: `comment ${n}`,
      dm: `dm ${n}`,
    });
    return store.getLead(id)!;
  };
  return { queue, approvedLead, advance: (min: number) => (now = new Date(now.getTime() + min * 60_000)) };
}

describe("SendQueue", () => {
  it("queues a comment on the post, then a connection request to the author", () => {
    const { queue, approvedLead } = setup();
    const lead = approvedLead();
    expect(queue.enqueueLead(lead).map((j) => [j.kind, j.targetUrl, j.text])).toEqual([
      ["comment", lead.post.url, lead.draft.comment],
      ["connect", "https://www.linkedin.com/in/sam/", ""],
    ]);
  });

  it("only comments on company pages, which can't receive connection requests", () => {
    const { queue, approvedLead } = setup();
    expect(queue.enqueueLead(approvedLead("https://www.linkedin.com/company/acme/")).map((j) => j.kind)).toEqual(["comment"]);
    expect(queue.enqueueLead(approvedLead(null)).map((j) => j.kind)).toEqual(["comment"]);
  });

  it("hands out one job at a time and sends the comment before the connection request", () => {
    const { queue, approvedLead, advance } = setup();
    queue.enqueueLead(approvedLead());
    const first = queue.claimNext()!;
    expect(first.kind).toBe("comment");
    expect(queue.claimNext()).toBeUndefined(); // one in progress
    queue.finish(first.id, true);

    advance(4);
    expect(queue.claimNext()).toBeUndefined(); // connect waits 5 min after enqueue
    advance(1);
    expect(queue.claimNext()!.kind).toBe("connect");
  });

  it("sends approved actions back to back by default, one at a time", () => {
    const { queue, approvedLead } = setup();
    queue.enqueueLead(approvedLead("https://www.linkedin.com/company/a/"));
    queue.enqueueLead(approvedLead("https://www.linkedin.com/company/b/"));
    queue.finish(queue.claimNext()!.id, true);
    expect(queue.claimNext()!.text).toBe("comment 2");
  });

  it("keeps a minimum gap between any two actions when one is configured", () => {
    const { queue, approvedLead, advance } = setup({ ...DEFAULT_LIMITS, minGapMinutes: 4 });
    queue.enqueueLead(approvedLead("https://www.linkedin.com/company/a/"));
    queue.enqueueLead(approvedLead("https://www.linkedin.com/company/b/"));
    queue.finish(queue.claimNext()!.id, true);
    advance(3.9);
    expect(queue.claimNext()).toBeUndefined();
    expect(queue.blockedReason()).toBe("spacing");
    advance(0.1);
    expect(queue.claimNext()!.text).toBe("comment 2");
  });

  it("stops at the daily cap for each kind, counting the last 24 hours", () => {
    const { queue, approvedLead, advance } = setup({ ...DEFAULT_LIMITS, perDay: { comment: 2, connect: 10, dm: 10 } });
    for (let i = 0; i < 3; i++) queue.enqueueLead(approvedLead("https://www.linkedin.com/company/x/"));
    for (let i = 0; i < 2; i++) {
      queue.finish(queue.claimNext()!.id, true);
      advance(5);
    }
    expect(queue.claimNext()).toBeUndefined();
    advance(24 * 60);
    expect(queue.claimNext()!.text).toBe("comment 3");
  });

  it("cancels the connection request when the comment fails", () => {
    const { queue, approvedLead, advance } = setup();
    const lead = approvedLead();
    queue.enqueueLead(lead);
    queue.finish(queue.claimNext()!.id, false, "comment box not found");
    advance(30);
    expect(queue.claimNext()).toBeUndefined();
    expect(queue.jobsForLead(lead.id).map((j) => [j.status, j.error])).toEqual([
      ["failed", "comment box not found"],
      ["cancelled", null],
    ]);
  });

  it("sends nothing while paused", () => {
    const { queue, approvedLead } = setup();
    queue.enqueueLead(approvedLead());
    queue.setPaused(true);
    expect(queue.claimNext()).toBeUndefined();
    expect(queue.blockedReason()).toBe("paused");
    queue.setPaused(false);
    expect(queue.claimNext()).toBeDefined();
  });

  it("retries a job the helper never reported back on, then gives up", () => {
    const { queue, approvedLead, advance } = setup();
    queue.enqueueLead(approvedLead("https://www.linkedin.com/company/x/"));
    const job = queue.claimNext()!;
    advance(11);
    expect(queue.claimNext()!.id).toBe(job.id); // back in the queue, second attempt
    advance(11);
    expect(queue.claimNext()).toBeUndefined();
    expect(queue.get(job.id)).toMatchObject({ status: "failed", attempts: 2, error: "No result from the Chrome helper" });
  });

  it("ignores a second result for a job that is already finished", () => {
    const { queue, approvedLead } = setup();
    queue.enqueueLead(approvedLead("https://www.linkedin.com/company/x/"));
    const job = queue.claimNext()!;
    queue.finish(job.id, true);
    expect(queue.finish(job.id, false, "late")).toMatchObject({ status: "sent", error: null });
  });

  it("summarises the queue for /queue", () => {
    const { queue, approvedLead } = setup();
    queue.enqueueLead(approvedLead());
    queue.finish(queue.claimNext()!.id, true);
    expect(queue.summary()).toMatchObject({ queued: 1, sentToday: { comment: 1, connect: 0, dm: 0 }, paused: false });
  });
});

describe("SendQueue after a dry run or manual send", () => {
  it("requeues a claimed job without using up an attempt", () => {
    const { queue, approvedLead } = setup();
    queue.enqueueLead(approvedLead("https://www.linkedin.com/company/x/"));
    const job = queue.claimNext()!;
    expect(queue.requeue(job.id)).toMatchObject({ status: "queued", attempts: 0 });
  });

  it("cancels a lead's unsent jobs", () => {
    const { queue, approvedLead } = setup();
    const lead = approvedLead();
    queue.enqueueLead(lead);
    expect(queue.cancelLead(lead.id)).toBe(2);
    expect(queue.claimNext()).toBeUndefined();
  });
});
