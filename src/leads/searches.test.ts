import { describe, expect, it } from "vitest";
import { DEFAULT_QUERIES, loadSearchConfig } from "./searches.js";

describe("loadSearchConfig", () => {
  it("uses 100 distinct nonempty buyer queries with balanced quotes by default", () => {
    const { queries } = loadSearchConfig({});
    expect(queries).toHaveLength(100);
    const normalized = queries.map((q) => q.replace(/["()]/g, "").trim().replace(/\s+/g, " ").toLowerCase());
    expect(new Set(normalized).size).toBe(100);
    for (const query of normalized) {
      expect(query).toMatch(/\b(looking for|need|seeking|recommend\w*|rfp|inviting proposals|outsource|who can build)\b/);
    }
    for (const query of queries) expect((query.match(/"/g) ?? []).length % 2).toBe(0);
  });

  it("looks for outsourced projects and proposal requests as well as individual developers", () => {
    const queries = loadSearchConfig({}).queries.join(" ");
    expect(queries).toContain("development partner");
    expect(queries).toContain("web development agency");
    expect(queries).toContain("RFP");
  });

  it("defaults to every 30 minutes, by relevance, top 100 per query since the last run", () => {
    const c = loadSearchConfig({});
    expect(c).toEqual({ queries: DEFAULT_QUERIES, maxPostsPerQuery: 100, everyHours: 0.5, apifyReserveUsd: 0.25, sortBy: "relevance", lookbackHours: 0.5 });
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
