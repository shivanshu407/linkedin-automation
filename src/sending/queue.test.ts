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
  return { queue, approvedLead, reopen: () => new SendQueue(db, new AppState(db), limits, () => now),
    advance: (min: number) => (now = new Date(now.getTime() + min * 60_000)) };
}

describe("Office queue recovery", () => {
  it("reserves room for an unconfirmed send until the owner checks it", () => {
    const { queue, approvedLead } = setup({ ...DEFAULT_LIMITS, perDay: { ...DEFAULT_LIMITS.perDay, comment: 1 } });
    queue.enableOffice();
    queue.enqueueLead(approvedLead(null));
    queue.enqueueLead(approvedLead(null));
    const job = queue.claimNext()!;
    queue.finish(job.id, false, "UNCONFIRMED: lost response");
    expect(queue.claimNext()).toBeUndefined();
    queue.resolveHold(job.id, "cancel");
    expect(queue.claimNext()?.text).toBe("comment 2");
  });

  it("holds an unfinished claim across restart until the owner confirms the send", () => {
    const { queue, approvedLead, advance, reopen } = setup();
    queue.enableOffice();
    const lead = approvedLead();
    queue.enqueueLead(lead);
    const first = queue.claimNext()!;
    const next = reopen();
    next.enableOffice();
    advance(20);
    expect(next.claimNext()).toBeUndefined();
    expect(next.heldJobs()).toMatchObject([{ id: first.id, status: "held" }]);
    expect(next.resolveHold(first.id, "sent")).toBe(true);
    expect(next.resolveHold(first.id, "retry")).toBe(false);
    expect(next.claimNext()?.kind).toBe("connect");
    expect(next.summary().sentToday.comment).toBe(1);
  });

  it("requires an explicit decision after a timeout and keeps a retry blocked while stopped", () => {
    const { queue, approvedLead, advance } = setup();
    queue.enableOffice();
    const lead = approvedLead();
    queue.enqueueLead(lead);
    const first = queue.claimNext()!;
    advance(11);
    expect(queue.claimNext()).toBeUndefined();
    expect(queue.get(first.id)?.status).toBe("held");
    queue.setPaused(true);
    expect(queue.resolveHold(first.id, "retry")).toBe(true);
    expect(queue.claimNext()).toBeUndefined();
    queue.setPaused(false);
    expect(queue.claimNext()?.id).toBe(first.id);
    queue.finish(first.id, false, "UNCONFIRMED: result unclear");
    expect(queue.jobsForLead(lead.id).map(j => j.status)).toEqual(["held", "queued", "queued"]);
    expect(queue.resolveHold(first.id, "cancel")).toBe(true);
    expect(queue.jobsForLead(lead.id).map(j => j.status)).toEqual(["cancelled", "cancelled", "cancelled"]);
  });

  it("freezes the next DM check and the 14-day acceptance clock across a restart", () => {
    const { queue, approvedLead, advance, reopen } = setup();
    queue.enableOffice();
    queue.enqueueLead(approvedLead());
    queue.finish(queue.claimNext()!.id, true);
    advance(5);
    queue.finish(queue.claimNext()!.id, true);
    advance(20);
    queue.setPaused(true);
    advance(20 * 24 * 60);
    const next = reopen();
    next.enableOffice();
    expect(next.isPaused()).toBe(true);
    next.setPaused(false);
    next.setPaused(false);
    advance(99);
    expect(next.claimNext()).toBeUndefined();
    advance(1);
    const dm = next.claimNext()!;
    expect(next.defer(dm.id).expired).toBe(false);
    advance(14 * 24 * 60);
    expect(next.defer(next.claimNext()!.id).expired).toBe(true);
  });
});

describe("SendQueue", () => {
  it("queues a comment on the post, a connection request, and the DM for when they accept", () => {
    const { queue, approvedLead } = setup();
    const lead = approvedLead();
    expect(queue.enqueueLead(lead).map((j) => [j.kind, j.targetUrl, j.text])).toEqual([
      ["comment", lead.post.url, lead.draft.comment],
      ["connect", "https://www.linkedin.com/in/sam/", ""],
      ["dm", "https://www.linkedin.com/in/sam/", lead.draft.dm],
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
    expect(queue.summary()).toMatchObject({ queued: 2, waitingForAccept: 0, sentToday: { comment: 1, connect: 0, dm: 0 }, paused: false });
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
    expect(queue.cancelLead(lead.id)).toBe(3);
    expect(queue.claimNext()).toBeUndefined();
  });
});

describe("SendQueue DMs after acceptance", () => {
  function sendCommentAndConnect() {
    const t = setup();
    const lead = t.approvedLead();
    t.queue.enqueueLead(lead);
    t.queue.finish(t.queue.claimNext()!.id, true); // comment
    t.advance(5);
    t.queue.finish(t.queue.claimNext()!.id, true); // connection request
    return { ...t, lead };
  }

  it("holds the DM until the connection request is sent and the first check is due (about 2 hours)", () => {
    const { queue, advance } = sendCommentAndConnect();
    expect(queue.claimNext()).toBeUndefined();
    expect(queue.summary().waitingForAccept).toBe(1);
    advance(2 * 60);
    expect(queue.claimNext()!.kind).toBe("dm");
  });

  it("checks again every 3 hours while they haven't accepted, without using up attempts", () => {
    const { queue, advance } = sendCommentAndConnect();
    advance(2 * 60);
    const dm = queue.claimNext()!;
    expect(queue.defer(dm.id)).toMatchObject({ expired: false, job: { status: "queued", attempts: 0 } });
    advance(2 * 60);
    expect(queue.claimNext()).toBeUndefined();
    advance(60);
    expect(queue.claimNext()!.id).toBe(dm.id);
  });

  it("gives up with NOT_ACCEPTED after 14 days", () => {
    const { queue, advance } = sendCommentAndConnect();
    advance(14 * 24 * 60);
    const dm = queue.claimNext()!;
    expect(queue.defer(dm.id)).toMatchObject({ expired: true, job: { status: "failed", error: "NOT_ACCEPTED: no acceptance within 14 days" } });
  });

  it("drops the DM when the connection request fails", () => {
    const { queue, approvedLead, advance } = setup();
    const lead = approvedLead();
    queue.enqueueLead(lead);
    queue.finish(queue.claimNext()!.id, true);
    advance(5);
    queue.finish(queue.claimNext()!.id, false, "NO_CONNECT: x");
    expect(queue.jobsForLead(lead.id).map((j) => j.status)).toEqual(["sent", "failed", "cancelled"]);
  });
});
