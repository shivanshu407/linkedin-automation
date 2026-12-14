import { describe, expect, it } from "vitest";
import { openDb } from "../db.js";
import { samplePost, sampleScore } from "./fixtures.js";
import { LeadStore } from "./store.js";
import { scorePost, type PostScore } from "../claude/scorer.js";
import { memoryDeps } from "../test-helpers.js";

const store = () => new LeadStore(openDb(":memory:"), () => new Date("2026-12-09T10:00:00Z"));

describe("LeadStore", () => {
  it("migrates old scores into stable office review links and leaves automatic drafts alone", async () => {
    const borderline = { ...sampleScore, fit_score: 5 };
    const { db, deps } = memoryDeps([{ parsed_output: sampleScore }, { parsed_output: borderline }]);
    const now = () => new Date("2026-12-14T06:30:00Z");
    const s = new LeadStore(db, now);
    const other = { ...samplePost, id: "other", text: "A different possible project" };
    s.savePost(samplePost);
    await scorePost(deps, samplePost);
    s.savePost(other);
    await scorePost(deps, other);
    expect(s.recentProspects().map(p => p.text)).toEqual([other.text, samplePost.text]);
    expect(db.prepare("SELECT * FROM opportunities").all()).toHaveLength(0);
    const page = s.prospectPage();
    expect(page.items.map(p => p.text)).toEqual([other.text]);
    const restored = new LeadStore(db, now);
    expect(restored.prospectPage()).toEqual(page);
    expect(restored.promotion(page.items[0]!.reviewId)?.score).toEqual(borderline);
  });

  it("does not revive a dismissed Haiku opportunity or expose an untrusted source link", () => {
    const s = store();
    s.saveOpportunity(samplePost, "A possible project");
    s.saveOpportunity({ ...samplePost, id: "unsafe", text: "unsafe", url: "https://linkedin.com.invalid/posts/1" }, "unsafe");
    const first = s.prospectPage();
    expect(first.items).toHaveLength(1);
    const id = first.items[0]!.reviewId;
    expect(s.dismissProspect(id)).toBe(true);
    s.saveOpportunity(samplePost, "A possible project");
    expect(s.prospectPage().items).toEqual([]);
    expect(s.requestPromotion(id)).toBe(false);
  });

  it("rolls back a lead that fails before its draft is stored", () => {
    const db = openDb(":memory:");
    const s = new LeadStore(db);
    db.exec("CREATE TRIGGER invalid_draft BEFORE INSERT ON drafts BEGIN SELECT RAISE(ABORT,'failed draft'); END;");
    expect(() => s.createLead(samplePost, sampleScore, { comment: "hello", dm: "hi" })).toThrow("failed draft");
    expect(db.prepare("SELECT * FROM leads").all()).toHaveLength(0);
  });

  it("keeps paid intermediary projects at fit five for manual review while excluding weak and Indian listings", async () => {
    const score = { ...sampleScore, fit_score: 5, client_country: "unknown", poster_type: "other" } as const;
    const { db, deps } = memoryDeps([score, score, { ...score, fit_score: 4 }, { ...score, client_country: "IN" }]
      .map((parsed_output) => ({ parsed_output })));
    const s = new LeadStore(db, () => new Date("2026-12-13T10:00:00Z"));
    const texts = [
      "Looking for a freelance developer for a fixed-price mobile app project.",
      "Seeking freelancers to build a WordPress site with an estimated budget of $1,000–$1,500.",
      "Seeking a freelance app developer. Budget $10.",
      "Seeking an agency to build an Indian website. Budget $10,000.",
    ];
    for (const [i, text] of texts.entries()) {
      const post = { ...samplePost, id: String(i), url: samplePost.url + i, text };
      s.savePost(post);
      await scorePost(deps, post);
    }
    expect(s.recentProspects().map((p) => p.text)).toEqual([texts[1], texts[0]]);
  });

  it("only shortlists recent software needs, with stricter fit for intermediaries and no duplicate ads", async () => {
    const cases: [string, Partial<PostScore>][] = [
      ["buyer", {}], ["copy", {}], ["relay", { poster_type: "other", fit_score: 6 }],
      ["weak-relay", { poster_type: "other" }], ["india", { client_country: "IN" }],
      ["vendor", { poster_type: "vendor_pitching" }], ["job", { poster_type: "recruiter_or_job_seeker" }],
      ["pitch", { is_requirement: false }], ["weak", { fit_score: 4 }], ["old", {}],
      ["unsafe", {}], ["reviewed", {}], ["unrelated", { category: "not_software" }],
    ];
    const { db, deps } = memoryDeps(cases.map(([, overrides]) => ({
      parsed_output: { ...sampleScore, fit_score: 5, ...overrides },
    })));
    const s = new LeadStore(db, () => new Date("2026-12-13T10:00:00Z"));
    for (const [id] of cases) {
      const post = {
        ...samplePost, id, text: id === "copy" ? "  BUYER " : id,
        url: id === "unsafe" ? "https://linkedin.com.example.org/posts/x" : samplePost.url + id,
        postedAt: id === "old" ? "2026-12-10T09:59:59Z" : "2026-12-12T10:00:00Z",
      };
      s.savePost(post);
      await scorePost(deps, post);
      if (id === "reviewed") s.setStatus(s.createLead(post, sampleScore, { comment: "c", dm: "d" }), "skipped");
    }
    const matches = s.recentProspects();
    expect(matches).toHaveLength(2);
    expect(matches.map((p) => p.text.trim().toLowerCase()).sort()).toEqual(["buyer", "relay"]);
  });

  it("counts unique posts and leads in the past 24 hours even after review", () => {
    let now = new Date("2026-12-09T09:59:59Z");
    const s = new LeadStore(openDb(":memory:"), () => now);
    const create = (id: string) => s.createLead({ ...samplePost, id }, sampleScore, { comment: "c", dm: "d" });
    create("old");
    now = new Date("2026-12-09T10:00:00Z");
    s.setStatus(create("new"), "approved");
    s.savePost({ ...samplePost, id: "filtered" });
    now = new Date("2026-12-10T10:00:00Z");
    expect(s.activityLastDay()).toEqual({ posts: 2, leads: 1 });
  });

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
