import { describe, expect, it, vi } from "vitest";
import { ApifyLimitError, ApifyPostSource, POST_SEARCH_ACTOR, toPost } from "./apify.js";
import { DISCOVERY_POSTS_PER_QUERY, loadSearchConfig } from "./searches.js";

const item = {
  id: "7536458531772776448",
  linkedinUrl: "https://www.linkedin.com/posts/sam_activity-7536458531772776448-3F27",
  content: "  Looking for a developer to build our booking app.  ",
  author: { name: "Sam Lee", info: "Owner, Lee Clinics", linkedinUrl: "https://www.linkedin.com/in/sam-lee-123?miniProfileUrn=urn%3Ali%3Afsd" },
  postedAt: { date: "2026-12-09T15:55:34.603Z" },
};

describe("toPost", () => {
  it("maps a harvestapi row to a post, tidying the text", () => {
    expect(toPost(item)).toEqual({
      id: "7536458531772776448",
      url: item.linkedinUrl,
      text: "Looking for a developer to build our booking app.",
      authorName: "Sam Lee",
      authorHeadline: "Owner, Lee Clinics",
      postedAt: "2026-12-09T15:55:34.603Z",
      authorUrl: "https://www.linkedin.com/in/sam-lee-123/",
    });
  });

  it("drops rows without an id, link or text", () => {
    expect(toPost({ ...item, id: undefined })).toBeUndefined();
    expect(toPost({ ...item, linkedinUrl: undefined })).toBeUndefined();
    expect(toPost({ ...item, content: "   " })).toBeUndefined();
  });

  it("falls back to entityId when id is missing", () => {
    expect(toPost({ ...item, id: undefined, entityId: "e1" })!.id).toBe("e1");
  });
});

function json(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });
}

describe("ApifyPostSource", () => {
  it("sends all 100 default queries together for both fresh and discovery searches", async () => {
    const { queries, maxPostsPerQuery, sortBy } = loadSearchConfig({});
    for (const limit of [maxPostsPerQuery, DISCOVERY_POSTS_PER_QUERY]) {
      const fetchImpl = vi.fn()
        .mockResolvedValueOnce(json({ data: { id: "r", status: "SUCCEEDED", defaultDatasetId: "ds" } }))
        .mockResolvedValueOnce(json([]));
      await new ApifyPostSource("tok", fetchImpl).search({ queries, maxPostsPerQuery: limit, sortBy });
      const input = JSON.parse(fetchImpl.mock.calls[0]![1].body);
      expect(input.searchQueries).toHaveLength(100);
      expect(input.searchQueries).toEqual(queries);
      expect(input.maxPosts).toBe(limit);
      expect(fetchImpl).toHaveBeenCalledTimes(2);
    }
  });

  it("runs the search with the queries and an exact posted-since time, waits, and returns the posts", async () => {
    const fetchImpl = vi
      .fn()
      .mockResolvedValueOnce(json({ data: { id: "run1", status: "RUNNING", defaultDatasetId: "ds1" } }))
      .mockResolvedValueOnce(json({ data: { id: "run1", status: "SUCCEEDED", defaultDatasetId: "ds1" } }))
      .mockResolvedValueOnce(json([item, { content: "no id" }]));
    const source = new ApifyPostSource("tok", fetchImpl as unknown as typeof fetch, async () => {});

    const posts = await source.search({
      queries: ['"need a developer" NOT hiring'],
      maxPostsPerQuery: 3,
      postedSince: "2026-12-09T14:55:00.000Z",
      sortBy: "relevance",
    });

    expect(posts.map((p) => p.id)).toEqual(["7536458531772776448"]);
    const [startUrl, startInit] = fetchImpl.mock.calls[0]!;
    expect(startUrl).toBe(`https://api.apify.com/v2/acts/${POST_SEARCH_ACTOR}/runs`);
    expect(JSON.parse(startInit.body)).toEqual({
      searchQueries: ['"need a developer" NOT hiring'],
      maxPosts: 3,
      sortBy: "relevance",
      profileScraperMode: "short",
      postedLimitDate: "2026-12-09T14:55:00.000Z",
    });
    expect(startInit.headers.Authorization).toBe("Bearer tok");
    expect(fetchImpl.mock.calls[2]![0]).toContain("/datasets/ds1/items");
  });

  it("looks back 24 hours when no posted-since time is given", async () => {
    const fetchImpl = vi
      .fn()
      .mockResolvedValueOnce(json({ data: { id: "r", status: "SUCCEEDED", defaultDatasetId: "ds" } }))
      .mockResolvedValueOnce(json([]));
    const source = new ApifyPostSource("tok", fetchImpl as unknown as typeof fetch, async () => {});
    await source.search({ queries: ["x"], maxPostsPerQuery: 1 });
    expect(JSON.parse(fetchImpl.mock.calls[0]![1].body)).toMatchObject({ postedLimit: "24h", sortBy: "date" });
  });

  it("keeps posts a failed run already collected", async () => {
    const fetchImpl = vi
      .fn()
      .mockResolvedValueOnce(json({ data: { id: "r", status: "TIMED-OUT", defaultDatasetId: "ds" } }))
      .mockResolvedValueOnce(json([item]));
    const source = new ApifyPostSource("tok", fetchImpl as unknown as typeof fetch, async () => {});
    await expect(source.search({ queries: ["x"], maxPostsPerQuery: 1 })).resolves.toHaveLength(1);
  });

  it("does not report an empty failed run as a healthy search with no matches", async () => {
    const fetchImpl = vi.fn()
      .mockResolvedValueOnce(json({ data: { id: "r", status: "FAILED", defaultDatasetId: "ds" } }))
      .mockResolvedValueOnce(json([]));
    const source = new ApifyPostSource("tok", fetchImpl, async () => {});
    await expect(source.search({ queries: ["x"], maxPostsPerQuery: 1 })).rejects.toThrow(/FAILED/);
  });

  it("reports a used-up plan as ApifyLimitError", async () => {
    const fetchImpl = vi.fn().mockResolvedValue(json({ error: { type: "not-enough-usage-to-run-paid-actor", message: "no credit" } }, 402));
    const source = new ApifyPostSource("tok", fetchImpl as unknown as typeof fetch);
    await expect(source.search({ queries: ["x"], maxPostsPerQuery: 1 })).rejects.toThrow(ApifyLimitError);
  });

  it("reads this month's usage and the plan limit", async () => {
    const fetchImpl = vi.fn().mockResolvedValue(json({ data: { current: { monthlyUsageUsd: 1.2 }, limits: { maxMonthlyUsageUsd: 5 } } }));
    const source = new ApifyPostSource("tok", fetchImpl as unknown as typeof fetch);
    await expect(source.monthlyUsage()).resolves.toEqual({ usedUsd: 1.2, limitUsd: 5 });
  });
});

describe("ApifyClient resilience (search hung on a dropped connection, 2026-12-10)", () => {
  it("puts a time limit on every request", async () => {
    const fetchImpl = vi.fn().mockResolvedValue(json({ data: { current: { monthlyUsageUsd: 1 }, limits: { maxMonthlyUsageUsd: 5 } } }));
    await new ApifyPostSource("tok", fetchImpl as unknown as typeof fetch).monthlyUsage();
    expect(fetchImpl.mock.calls[0]![1].signal).toBeInstanceOf(AbortSignal);
  });

  it("retries a dropped status check instead of failing or hanging", async () => {
    const fetchImpl = vi
      .fn()
      .mockResolvedValueOnce(json({ data: { id: "r", status: "RUNNING", defaultDatasetId: "ds" } }))
      .mockRejectedValueOnce(new TypeError("fetch failed"))
      .mockResolvedValueOnce(json({ data: { id: "r", status: "SUCCEEDED", defaultDatasetId: "ds" } }))
      .mockResolvedValueOnce(json([item]));
    const source = new ApifyPostSource("tok", fetchImpl as unknown as typeof fetch, async () => {});
    await expect(source.search({ queries: ["x"], maxPostsPerQuery: 1 })).resolves.toHaveLength(1);
  });

  it("never retries starting a run, so a search can't be started (and paid for) twice", async () => {
    const fetchImpl = vi.fn().mockRejectedValue(new TypeError("fetch failed"));
    const source = new ApifyPostSource("tok", fetchImpl as unknown as typeof fetch, async () => {});
    await expect(source.search({ queries: ["x"], maxPostsPerQuery: 1 })).rejects.toThrow("fetch failed");
    expect(fetchImpl).toHaveBeenCalledTimes(1);
  });
});
