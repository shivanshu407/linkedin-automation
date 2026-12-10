/**
 * LinkedIn search-bar queries. LinkedIn treats quotes loosely, so most results only share some words with
 * the query; relevance sorting (below) is what puts real matches first. These are the query styles that
 * found the most genuine buyers in a measured test on 2026-12-10 (see knowledge-base/search-cycle.md).
 * Results cover all of LinkedIn; clients outside India are picked by the Opus scorer, not by the search.
 */
export const DEFAULT_QUERIES = [
  '"looking for a freelance developer" OR "looking for a freelancer" NOT hiring',
  '"looking for a developer" NOT hiring NOT job',
  '"need a developer" NOT hiring NOT job',
  "looking for a developer to build our app",
  '"recommend a developer" OR "recommend an agency" OR "recommendations for a developer"',
];

export type SearchSort = "relevance" | "date";

export interface SearchConfig {
  queries: string[];
  maxPostsPerQuery: number;
  everyHours: number;
  /** "relevance" puts posts that actually match first; "date" returns the newest loose matches. */
  sortBy: SearchSort;
  /** Each search covers at least this many hours back, so relevance has a pool to rank. */
  lookbackHours: number;
  /** Stop searching once Apify's monthly usage is within this many dollars of the plan limit. */
  apifyReserveUsd: number;
}

function list(raw: string | undefined, fallback: string[]): string[] {
  const items = raw?.split("|").map((s) => s.trim()).filter(Boolean);
  return items?.length ? items : fallback;
}

function positive(raw: string | undefined, fallback: number, name: string): number {
  if (!raw?.trim()) return fallback;
  const n = Number(raw);
  if (!Number.isFinite(n) || n <= 0) throw new Error(`${name} must be a positive number, got "${raw}"`);
  return n;
}

function sort(raw: string | undefined): SearchSort {
  if (!raw?.trim()) return "relevance";
  if (raw === "relevance" || raw === "date") return raw;
  throw new Error(`SEARCH_SORT must be "relevance" or "date", got "${raw}"`);
}

/**
 * Every 30 minutes, sorted by relevance, top 100 posts per query from the posts published since the
 * previous run (a 30-minute lookback plus the scheduler's 5-minute overlap), so each post is paid for about
 * once. The user chose coverage over Apify cost on 2026-12-10 ("don't worry about apify credits at all",
 * "take top 100"). Ceiling: 5 x 100 x 48 = 24,000 posts a day (about $48/day at $0.002 a post), though a
 * 35-minute window usually holds fewer. Claude spend stays paced under the $160 cap. The Apify reserve
 * check stops searches cleanly when the plan's credit runs out. Lists in env are separated by "|".
 */
export function loadSearchConfig(env: NodeJS.ProcessEnv = process.env): SearchConfig {
  return {
    queries: list(env.SEARCH_QUERIES, DEFAULT_QUERIES),
    maxPostsPerQuery: Math.round(positive(env.SEARCH_POSTS_PER_QUERY, 100, "SEARCH_POSTS_PER_QUERY")),
    everyHours: positive(env.SEARCH_EVERY_HOURS, 0.5, "SEARCH_EVERY_HOURS"),
    sortBy: sort(env.SEARCH_SORT?.trim()),
    lookbackHours: positive(env.SEARCH_LOOKBACK_HOURS, 0.5, "SEARCH_LOOKBACK_HOURS"),
    apifyReserveUsd: positive(env.APIFY_RESERVE_USD, 0.25, "APIFY_RESERVE_USD"),
  };
}
