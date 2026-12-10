import { describe, expect, it } from "vitest";
import { openDb } from "../db.js";
import { samplePost, sampleScore } from "./fixtures.js";
import { LeadStore } from "./store.js";

const store = () => new LeadStore(openDb(":memory:"), () => new Date("2026-12-09T10:00:00Z"));

describe("LeadStore", () => {
  it("remembers posts so the same post is never processed twice", () => {
    const s = store();
    expect(s.savePost(samplePost)).toBe(true);
    expect(s.savePost(samplePost)).toBe(false);
    expect(s.hasPost(samplePost.id)).toBe(true);
    expect(s.hasPost("other")).toBe(false);
  });

  it("creates a pending lead with Claude's draft as version 1", () => {
    const s = store();
    const id = s.createLead(samplePost, sampleScore, { comment: "c1", dm: "d1" });
    expect(s.getLead(id)).toMatchObject({
      status: "pending",
      post: { id: samplePost.id, authorName: "Sam Lee" },
      score: { fit_score: 9 },
      draft: { version: 1, comment: "c1", dm: "d1" },
    });
    expect(s.events(id)).toEqual([{ action: "created", detail: null }]);
  });

  it("keeps every draft version and returns the latest", () => {
    const s = store();
    const id = s.createLead(samplePost, sampleScore, { comment: "c1", dm: "d1" });
    expect(s.addDraft(id, { comment: "c2", dm: "d2" }, "shorter")).toBe(2);
    expect(s.getLead(id)!.draft).toEqual({ version: 2, comment: "c2", dm: "d2" });
  });

  it("knows which lead is waiting for edit instructions", () => {
    const s = store();
    const id = s.createLead(samplePost, sampleScore, { comment: "c", dm: "d" });
    expect(s.editingLead()).toBeUndefined();
    s.setStatus(id, "editing");
    expect(s.editingLead()).toBe(id);
    s.setStatus(id, "approved");
    expect(s.editingLead()).toBeUndefined();
  });
});

describe("LeadStore author links", () => {
  it("keeps the author's profile link with the post", () => {
    const s = new LeadStore(openDb(":memory:"));
    const id = s.createLead({ ...samplePost, authorUrl: "https://www.linkedin.com/in/sam/" }, sampleScore, { comment: "c", dm: "d" });
    expect(s.getLead(id)!.post.authorUrl).toBe("https://www.linkedin.com/in/sam/");
  });
});
