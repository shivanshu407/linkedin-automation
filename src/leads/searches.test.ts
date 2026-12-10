import { describe, expect, it } from "vitest";
import { DEFAULT_QUERIES, loadSearchConfig } from "./searches.js";

describe("loadSearchConfig", () => {
  it("defaults to every 3 hours over the last day, by relevance, 20 posts a query (about $1.60 a day at most)", () => {
    const c = loadSearchConfig({});
    expect(c).toEqual({ queries: DEFAULT_QUERIES, maxPostsPerQuery: 20, everyHours: 3, apifyReserveUsd: 0.25, sortBy: "relevance", lookbackHours: 24 });
    const maxPostsPerDay = c.queries.length * c.maxPostsPerQuery * (24 / c.everyHours);
    expect(maxPostsPerDay * 0.002).toBeCloseTo(1.6, 3);
  });

  it("can switch back to newest-first from env, and rejects unknown sorts", () => {
    expect(loadSearchConfig({ SEARCH_SORT: "date", SEARCH_LOOKBACK_HOURS: "1" })).toMatchObject({ sortBy: "date", lookbackHours: 1 });
    expect(() => loadSearchConfig({ SEARCH_SORT: "best" })).toThrow(/SEARCH_SORT/);
  });

  it("accepts fractional hours from env", () => {
    expect(loadSearchConfig({ SEARCH_EVERY_HOURS: "0.25" }).everyHours).toBe(0.25);
  });

  it("excludes job ads at the source in the developer queries", () => {
    expect(DEFAULT_QUERIES.filter((q) => q.includes("NOT hiring")).length).toBeGreaterThanOrEqual(3);
  });

  it("takes queries from env, separated by |", () => {
    const c = loadSearchConfig({ SEARCH_QUERIES: '"need an app" | "build a CRM"', SEARCH_EVERY_HOURS: "6", SEARCH_POSTS_PER_QUERY: "5" });
    expect(c.queries).toEqual(['"need an app"', '"build a CRM"']);
    expect(c.everyHours).toBe(6);
    expect(c.maxPostsPerQuery).toBe(5);
  });

  it("rejects nonsense numbers", () => {
    expect(() => loadSearchConfig({ SEARCH_EVERY_HOURS: "0" })).toThrow(/SEARCH_EVERY_HOURS/);
    expect(() => loadSearchConfig({ SEARCH_POSTS_PER_QUERY: "lots" })).toThrow(/SEARCH_POSTS_PER_QUERY/);
  });
});
