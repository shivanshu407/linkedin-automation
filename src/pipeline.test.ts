import { describe, expect, it } from "vitest";
import type { PostScore } from "./claude/scorer.js";
import { readDataset } from "./dataset/export.js";
import { ApifyLimitError, type PostSource, type SearchParams } from "./leads/apify.js";
import { sampleScore } from "./leads/fixtures.js";
import type { LinkedInPost } from "./leads/post.js";
import type { SearchConfig } from "./leads/searches.js";
import { LeadStore } from "./leads/store.js";
import { runCycle, summaryText, type LeadSink } from "./pipeline.js";
import { memoryDeps, type FakeResponse } from "./test-helpers.js";

const post = (id: string, text = `We're looking for a developer to build our booking app (${id}).`): LinkedInPost => ({
  id,
  url: `https://li/${id}`,
  text,
  authorName: `author ${id}`,
});
const jobAd = (id: string) => post(id, "We are hiring a React developer, 5+ years of experience, apply now.");

class FakeSource implements PostSource {
  calls: SearchParams[] = [];
  constructor(
    private readonly result: LinkedInPost[] | Error,
    private readonly usage = { usedUsd: 0.5, limitUsd: 29 },
  ) {}
  async search(p: SearchParams) {
    this.calls.push(p);
    if (this.result instanceof Error) throw this.result;
    return this.result;
  }
  async monthlyUsage() {
    return this.usage;
  }
}

class FakeSink implements LeadSink {
  sent: number[] = [];
  async sendLead(id: number) {
    this.sent.push(id);
  }
  async notify() {}
}

const search: SearchConfig = {
  queries: ['"need a developer"'],
  maxPostsPerQuery: 3,
  everyHours: 1,
  apifyReserveUsd: 0.25,
  sortBy: "relevance",
  lookbackHours: 24,
};
const yes: FakeResponse = { parsed_output: { buyer: true, reason: "wants an app" }, model: "claude-haiku-5-5" };
const no: FakeResponse = { parsed_output: { buyer: false, reason: "news" }, model: "claude-haiku-5-5" };
const good: FakeResponse = { parsed_output: sampleScore };
const weak: FakeResponse = { parsed_output: { ...sampleScore, fit_score: 3 } satisfies PostScore };
const draft: FakeResponse = { parsed_output: { comment: "c", dm: "d" } };

function setup(claude: FakeResponse[], source: FakeSource, capUsd = 160, now = new Date("2026-12-09T10:00:00Z")) {
  const m = memoryDeps(claude, capUsd);
  const store = new LeadStore(m.db);
  const sink = new FakeSink();
  const run = () => runCycle({ source, store, deps: m.deps, sink, search, postedSince: "2026-12-09T08:55:00.000Z", now: () => now });
  return { ...m, store, sink, run };
}

describe("runCycle", () => {
  it("fully scores budgeted freelance builds without letting a quick rejection hide them", async () => {
    const source = new FakeSource([
      post("site", "Seeking freelancers with 4+ years of experience for a WordPress site. Estimated budget of $1,000–$1,500."),
      post("app", "Looking for a freelance mobile developer for a fixed-price project, not a full-time position."),
      post("job", "Full-time position. Looking for a developer to join our team. Project budget $60k."),
    ]);
    const { run, db, sink } = setup([good, draft, weak], source);
    expect(await run()).toMatchObject({ scored: 2, filtered: 1, gated: 0, leads: 1 });
    expect(readDataset(db, "gate")).toHaveLength(0);
    expect(readDataset(db, "score").map((c) => c.subject_id)).toEqual(["site", "app"]);
    expect(sink.sent).toHaveLength(1);
  });

  it("gates with Haiku, scores with Opus, drafts the ones that qualify, and sends them as leads", async () => {
    const source = new FakeSource([post("a"), post("b")]);
    const { run, sink, store, parse, db } = setup([yes, good, draft, yes, weak], source);

    const sum = await run();

    expect(sum).toMatchObject({ fetched: 2, duplicates: 0, filtered: 0, gated: 0, scored: 2, leads: 1, failed: 0 });
    expect(store.getLead(sink.sent[0]!)!.post.id).toBe("a");
    expect(parse.mock.calls.map((c) => c[0].model)).toEqual([
      "claude-haiku-5-5",
      "claude-opus-5-5",
      "claude-opus-5-5",
      "claude-haiku-5-5",
      "claude-opus-5-5",
    ]);
    expect(source.calls[0]).toEqual({ queries: search.queries, maxPostsPerQuery: 3, postedSince: "2026-12-09T08:55:00.000Z", sortBy: "relevance" });
    expect(readDataset(db, "gate")).toHaveLength(2);
  });

  it("never sends Haiku-rejected posts to Opus", async () => {
    const source = new FakeSource([post("a")]);
    const { run, parse } = setup([no], source);
    expect(await run()).toMatchObject({ gated: 1, scored: 0, leads: 0 });
    expect(parse).toHaveBeenCalledTimes(1);
  });

  it("drops job ads with the free filter, before any paid call, and remembers them", async () => {
    const source = new FakeSource([jobAd("j")]);
    const { run, parse, store } = setup([yes], source);
    expect(await run()).toMatchObject({ filtered: 1, gated: 0, scored: 0 });
    expect(parse).not.toHaveBeenCalled();
    expect(store.hasPost("j")).toBe(true);
  });

  it("never pays twice for a post: skips posts seen before and repeats within the batch", async () => {
    const source = new FakeSource([post("old"), post("x"), post("x")]);
    const { run, store, parse } = setup([no], source);
    store.savePost(post("old"));
    expect(await run()).toMatchObject({ fetched: 3, duplicates: 2, gated: 1 });
    expect(parse).toHaveBeenCalledTimes(1);
  });

  it("doesn't search when Apify's monthly credit is nearly used up", async () => {
    const source = new FakeSource([post("a")], { usedUsd: 28.9, limitUsd: 29 });
    const { run, parse } = setup([yes], source);
    const sum = await run();
    expect(source.calls).toHaveLength(0);
    expect(parse).not.toHaveBeenCalled();
    expect(sum.stopped).toMatch(/Apify credit nearly used up/);
  });

  it("stops cleanly when Apify reports the credit is gone", async () => {
    const source = new FakeSource(new ApifyLimitError("no credit", 402));
    const { run } = setup([yes], source);
    expect(await run()).toMatchObject({ fetched: 0, stopped: "Apify credit used up" });
  });

  it("stops at the Claude monthly cap and keeps every unscored post scorable later", async () => {
    const source = new FakeSource([post("a"), post("b")]);
    // Last hour of the month, so pacing allows the full cap; $159.90 spent still fits a cheap Haiku gate
    // but not an Opus score.
    const { run, cap, store, parse } = setup([yes], source, 160, new Date("2026-12-31T23:00:00Z"));
    cap.record("claude-opus-5-5", "earlier", { input_tokens: 0, output_tokens: 7_995_000 });
    const sum = await run();
    expect(parse.mock.calls.map((c) => c[0].model)).toEqual(["claude-haiku-5-5"]);
    expect(sum.stopped).toBe("Claude monthly cap reached");
    expect(store.hasPost("a")).toBe(false);
    expect(store.hasPost("b")).toBe(false);
  });

  it("pauses when Claude spending runs ahead of an even pace through the month", async () => {
    const source = new FakeSource([post("a")]);
    // 9 Dec 10:00 is ~27% through December: allowance = 160 x 0.27 + 10 buffer ≈ $53.
    const { run, cap, store, parse } = setup([yes], source, 160, new Date("2026-12-09T10:00:00Z"));
    cap.record("claude-opus-5-5", "earlier", { input_tokens: 0, output_tokens: 3_000_000 }); // $60
    const sum = await run();
    expect(parse).not.toHaveBeenCalled();
    expect(sum.stopped).toMatch(/^Claude budget pacing \(\$60\.00 spent, \$53\.\d\d allowed/);
    expect(store.hasPost("a")).toBe(false);
  });
});

describe("summaryText", () => {
  it("summarises a cycle with the filtering funnel, adding problems when there are any", () => {
    expect(summaryText({ fetched: 20, duplicates: 5, filtered: 9, gated: 4, scored: 2, leads: 1, failed: 0 })).toBe(
      "🔎 Search done: 20 posts found, 15 new, 1 lead for you.\nFiltered out: 9 by keywords, 4 by the quick check, 1 after full scoring.",
    );
    expect(
      summaryText({ fetched: 0, duplicates: 0, filtered: 0, gated: 0, scored: 0, leads: 0, failed: 0, stopped: "Apify credit used up" }),
    ).toBe("🔎 Search done: 0 posts found, 0 new, 0 leads for you.\n⚠️ Stopped early: Apify credit used up.");
  });
});
