import { setTimeout as sleep } from "node:timers/promises";
import { withRetry } from "../net.js";
import { cleanLinkedInUrl, type LinkedInPost } from "./post.js";

/**
 * harvestapi's LinkedIn post search. Switched from monkey.d.scraping on 2026-12-09: that one saw only ~21
 * posts a week; this one runs LinkedIn's own search (Boolean operators work) and accepts an exact
 * "posted since" time, so hourly runs neither miss posts nor pay twice for them. ~$0.002 per post.
 */
export const POST_SEARCH_ACTOR = "harvestapi~linkedin-post-search";

export interface SearchParams {
  /** LinkedIn search-bar queries; quotes, OR and NOT work. */
  queries: string[];
  maxPostsPerQuery: number;
  /** ISO date-time: only posts published at or after this moment. */
  postedSince?: string;
  /** Defaults to "date". */
  sortBy?: "relevance" | "date";
}

export interface PostSource {
  search(params: SearchParams): Promise<LinkedInPost[]>;
  monthlyUsage(): Promise<{ usedUsd: number; limitUsd: number }>;
}

export class ApifyError extends Error {
  constructor(message: string, readonly status: number, readonly type?: string) {
    super(message);
    this.name = "ApifyError";
  }
}

/** Apify refused because the plan's monthly credit is used up (or close to it). */
export class ApifyLimitError extends ApifyError {
  constructor(message: string, status: number, type?: string) {
    super(message, status, type);
    this.name = "ApifyLimitError";
  }
}

interface SearchItem {
  id?: string;
  entityId?: string;
  linkedinUrl?: string;
  content?: string;
  author?: { name?: string; info?: string; linkedinUrl?: string };
  postedAt?: { date?: string };
}

/** Converts one scraper row to a post. Rows without an id, link or text are dropped. */
export function toPost(item: SearchItem): LinkedInPost | undefined {
  const id = item.id ?? item.entityId;
  const text = item.content?.trim();
  if (!id || !item.linkedinUrl || !text) return undefined;
  return {
    id,
    url: item.linkedinUrl,
    text,
    authorName: item.author?.name?.trim() || "unknown",
    // For people this is their headline; for company pages harvestapi gives the follower count.
    authorHeadline: item.author?.info?.trim() || undefined,
    postedAt: item.postedAt?.date ?? undefined,
    authorUrl: cleanLinkedInUrl(item.author?.linkedinUrl),
  };
}

const TERMINAL = new Set(["SUCCEEDED", "FAILED", "ABORTED", "TIMED-OUT"]);
/** waitForFinish=60 holds a request up to 60s, so allow 90s; everything else gets 60s. */
const POLL_TIMEOUT_MS = 90_000;
const REQUEST_TIMEOUT_MS = 60_000;
/** A search never waits on Apify longer than this; whatever the run collected by then is used. */
const MAX_RUN_WAIT_MS = 15 * 60_000;

/** Thin Apify API client: run an actor to the end and read its results. Shared by every scraper we use. */
export class ApifyClient {
  constructor(
    private readonly token: string,
    private readonly fetchImpl: typeof fetch = fetch,
    private readonly pollPause: (ms: number) => Promise<unknown> = sleep,
  ) {}

  /** Every request has a time limit. Reads (GET) retry connection errors; starting a run (POST) never does, so it can't start twice. */
  private api<T>(path: string, init?: { method?: string; body?: unknown }): Promise<T> {
    const method = init?.method ?? "GET";
    const once = () => this.request<T>(path, method, init?.body);
    return method === "GET" ? withRetry(once, 3, this.pollPause) : once();
  }

  private async request<T>(path: string, method: string, body: unknown): Promise<T> {
    const res = await this.fetchImpl(`https://api.apify.com/v2${path}`, {
      method,
      headers: { Authorization: `Bearer ${this.token}`, "content-type": "application/json" },
      body: body === undefined ? undefined : JSON.stringify(body),
      signal: AbortSignal.timeout(path.includes("waitForFinish") ? POLL_TIMEOUT_MS : REQUEST_TIMEOUT_MS),
    });
    const json = (await res.json().catch(() => ({}))) as { data?: T; error?: { type?: string; message?: string } } & T;
    if (!res.ok) {
      const type = json.error?.type;
      const message = json.error?.message ?? `HTTP ${res.status}`;
      // Assumed signals for "credit used up": HTTP 402, or an error type about usage/limits. Not observed yet.
      if (res.status === 402 || /usage|limit|credit|payment/i.test(type ?? "")) {
        throw new ApifyLimitError(message, res.status, type);
      }
      throw new ApifyError(message, res.status, type);
    }
    return (json.data ?? json) as T;
  }

  /** Starts an actor run, waits for it to end, and returns its dataset items. */
  async runActor<T = unknown>(actorId: string, input: unknown): Promise<T[]> {
    let run = await this.api<{ id: string; status: string; defaultDatasetId: string }>(`/acts/${actorId}/runs`, {
      method: "POST",
      body: input,
    });
    // waitForFinish holds the request up to 60s, so this loop rarely spins more than a few times.
    const deadline = Date.now() + MAX_RUN_WAIT_MS;
    for (let i = 0; i < 30 && !TERMINAL.has(run.status) && Date.now() < deadline; i++) {
      run = await this.api(`/actor-runs/${run.id}?waitForFinish=60`);
      if (!TERMINAL.has(run.status)) await this.pollPause(1000);
    }
    // Even a failed or timed-out run can hold items it already collected (and was charged for), so keep them.
    const items = await this.api<T[]>(`/datasets/${run.defaultDatasetId}/items?clean=true`);
    if (!items.length && run.status !== "SUCCEEDED") {
      throw new Error(`Apify run ended without results (status: ${run.status})`);
    }
    return items;
  }

  async monthlyUsage(): Promise<{ usedUsd: number; limitUsd: number }> {
    const d = await this.api<{ current?: { monthlyUsageUsd?: number }; limits?: { maxMonthlyUsageUsd?: number } }>(
      "/users/me/limits",
    );
    return { usedUsd: d.current?.monthlyUsageUsd ?? 0, limitUsd: d.limits?.maxMonthlyUsageUsd ?? 0 };
  }
}

export class ApifyPostSource implements PostSource {
  private readonly client: ApifyClient;

  constructor(token: string, fetchImpl: typeof fetch = fetch, pollPause: (ms: number) => Promise<unknown> = sleep) {
    this.client = new ApifyClient(token, fetchImpl, pollPause);
  }

  async search(params: SearchParams): Promise<LinkedInPost[]> {
    const input = {
      searchQueries: params.queries,
      maxPosts: params.maxPostsPerQuery,
      sortBy: params.sortBy ?? "date",
      profileScraperMode: "short",
      ...(params.postedSince ? { postedLimitDate: params.postedSince } : { postedLimit: "24h" }),
    };
    const items = await this.client.runActor<SearchItem>(POST_SEARCH_ACTOR, input);
    return items.map(toPost).filter((p): p is LinkedInPost => p !== undefined);
  }

  monthlyUsage(): Promise<{ usedUsd: number; limitUsd: number }> {
    return this.client.monthlyUsage();
  }
}
