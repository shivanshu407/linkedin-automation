import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { AppState } from "../db.js";
import type { PostSource } from "../leads/apify.js";
import { samplePost, sampleScore } from "../leads/fixtures.js";
import { loadSearchConfig } from "../leads/searches.js";
import { LeadStore } from "../leads/store.js";
import { CycleScheduler, type SearchTrigger } from "../scheduler.js";
import { memoryDeps } from "../test-helpers.js";
import { runSearch, searchStatus } from "./search.js";

function setup() {
  const { db, deps, parse } = memoryDeps([
    { parsed_output: { buyer: true, reason: "needs a developer" } },
    { parsed_output: sampleScore },
    { parsed_output: { comment: "c", dm: "d" } },
  ]);
  const state = new AppState(db);
  const now = () => new Date("2026-12-13T06:30:00Z");
  const store = new LeadStore(db, now);
  const source = {
    monthlyUsage: vi.fn<PostSource["monthlyUsage"]>().mockResolvedValue({ usedUsd: 1, limitUsd: 10 }),
    search: vi.fn<PostSource["search"]>().mockResolvedValue([]),
  };
  const sink = { sendLead: vi.fn().mockResolvedValue(undefined), notify: vi.fn().mockResolvedValue(undefined) };
  const search = loadSearchConfig({});
  const run = (trigger: SearchTrigger, postedSince?: string) =>
    runSearch({ source, sink, store, deps, search, now, postedSince }, state, trigger);
  return { run, db, state, source, sink, parse, search, now };
}

describe("search notifications", () => {
  beforeEach(() => {
    vi.spyOn(console, "log").mockImplementation(() => {});
    vi.spyOn(console, "error").mockImplementation(() => {});
  });
  afterEach(() => vi.restoreAllMocks());

  it("sends nothing on empty or rejected scheduled searches and retains a timestamped report", async () => {
    const { run, sink, source, db } = setup();
    await run("scheduled");
    source.search.mockResolvedValueOnce([{ ...samplePost, text: "We're hiring a developer to join our team. Apply now!" }]);
    await run("scheduled");
    expect(sink.notify).not.toHaveBeenCalled();
    expect(sink.sendLead).not.toHaveBeenCalled();
    const status = searchStatus(new AppState(db), false);
    expect(status).toContain("12:00 IST");
    expect(status).toContain("1 by keywords");
  });

  it("delivers a discovery lead once without a second notification or a second model pass", async () => {
    const { run, sink, source, state, parse, now } = setup();
    const scheduler = new CycleScheduler((since, trigger) => run(trigger, since), state, 0.5, now, 0.5);
    await scheduler.tick(true);
    source.search.mockResolvedValue([{ ...samplePost, text: "Need a web developer" }]);
    await scheduler.tick(true);
    expect(source.search).toHaveBeenLastCalledWith(expect.objectContaining({
      postedSince: "2026-12-12T06:30:00.000Z", maxPostsPerQuery: 20, sortBy: "relevance",
    }));
    expect(searchStatus(state, true)).toContain("Search in progress");
    expect(searchStatus(state, false)).toContain("24-hour search");
    await run("scheduled");
    expect(source.search).toHaveBeenLastCalledWith(expect.objectContaining({ maxPostsPerQuery: 100 }));
    expect(sink.sendLead).toHaveBeenCalledTimes(1);
    expect(sink.notify).not.toHaveBeenCalled();
    expect(parse).toHaveBeenCalledTimes(3);
  });

  it("respects lower custom per-query limits during discovery", async () => {
    const { run, search, source } = setup();
    search.maxPostsPerQuery = 5;
    await run("discovery");
    expect(source.search).toHaveBeenCalledWith(expect.objectContaining({ maxPostsPerQuery: 5 }));
  });

  it("answers explicit manual searches even without a match", async () => {
    const { run, sink } = setup();
    await run("manual");
    expect(sink.notify).toHaveBeenCalledWith(expect.stringContaining("0 leads"));
  });

  it("reports a budget stop once across scheduled runs, then alerts on recurrence after recovery", async () => {
    const { run, sink, source } = setup();
    source.monthlyUsage.mockResolvedValue({ usedUsd: 9.8, limitUsd: 10 });
    await run("scheduled");
    source.monthlyUsage.mockResolvedValue({ usedUsd: 9.9, limitUsd: 10 });
    await run("discovery");
    expect(source.search).not.toHaveBeenCalled();
    expect(sink.notify).toHaveBeenCalledTimes(1);
    expect(sink.notify).toHaveBeenCalledWith(expect.stringContaining("Apify credit"));
    source.monthlyUsage.mockResolvedValueOnce({ usedUsd: 0, limitUsd: 10 });
    await run("scheduled");
    await run("scheduled");
    expect(sink.notify).toHaveBeenCalledTimes(2);
  });

  it("reports a processing failure without sending a routine search summary", async () => {
    const { run, source, sink, parse } = setup();
    source.search.mockResolvedValue([samplePost]);
    parse.mockReset().mockRejectedValueOnce(new Error("provider unavailable"));
    await run("scheduled");
    expect(sink.notify).toHaveBeenCalledWith(expect.stringContaining("could not be processed"));
    expect(sink.sendLead).not.toHaveBeenCalled();
  });

  it("warns once for recurring search failures and never publishes raw errors", async () => {
    const { run, sink, source, state } = setup();
    source.search.mockRejectedValue(new Error("private provider details"));
    await run("scheduled");
    await run("scheduled");
    expect(sink.notify).toHaveBeenCalledTimes(1);
    await run("manual");
    expect(sink.notify).toHaveBeenCalledTimes(2);
    expect(sink.notify).toHaveBeenLastCalledWith(expect.stringContaining("search failed"));
    expect(searchStatus(state, false)).not.toContain("private provider details");
  });
});
