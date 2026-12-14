import { describe, expect, it } from "vitest";
import { OFFICE_QUERIES } from "./office-queries.js";
import { prefilter } from "./prefilter.js";
import { DEFAULT_QUERIES, loadSearchConfig } from "./searches.js";

describe("office search catalogue", () => {
  it("keeps the original 100 in order and leaves the server defaults alone", () => {
    expect(OFFICE_QUERIES.slice(0, 100)).toEqual(DEFAULT_QUERIES.map((query) => ({ query, category: "original" })));
    expect(loadSearchConfig({}).queries).toHaveLength(100);
  });

  it("covers the agreed five new buyer contexts", () => {
    const totals: Record<string, number> = {};
    for (const { category } of OFFICE_QUERIES) totals[category] = (totals[category] ?? 0) + 1;
    expect(totals).toEqual({ original: 100, purchase: 100, problem: 100, referral: 75, rescue: 65, outsourcing: 60 });
  });

  it("contains 500 distinct searches even after normalizing case, spacing and punctuation", () => {
    const normalized = OFFICE_QUERIES.map(({ query }) => query.toLowerCase().replace(/[^a-z0-9]+/g, " ").trim());
    expect(new Set(normalized).size).toBe(500);
  });

  it("allows representative first-person matches from each new search to reach Haiku or Opus", () => {
    for (const { query } of OFFICE_QUERIES.slice(100)) {
      const text = "Our business update this week: " + query.replaceAll('"', "").replace(" AND ", " ");
      expect(prefilter({ id: "abc", url: "url", authorName: "Owner", text }).pass, query).toBe(true);
    }
  });

  it("has two nonempty, quoted search phrases in each new query", () => {
    for (const { query } of OFFICE_QUERIES.slice(100)) expect(query).toMatch(/^"[^"\n]+" AND "[^"\n]+"$/);
  });
});
