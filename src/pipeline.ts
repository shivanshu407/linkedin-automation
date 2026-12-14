import { draftReply } from "./claude/drafter.js";
import { gatePost } from "./claude/gate.js";
import { paceAllowanceUsd } from "./claude/pacing.js";
import { qualifies, scorePost } from "./claude/scorer.js";
import { SpendCapReachedError } from "./claude/spend-cap.js";
import type { ClaudeDeps } from "./claude/structured-call.js";
import { ApifyLimitError, type PostSource } from "./leads/apify.js";
import type { LinkedInPost } from "./leads/post.js";
import { hasProjectBudget, prefilter } from "./leads/prefilter.js";
import type { SearchConfig } from "./leads/searches.js";
import type { LeadStore } from "./leads/store.js";

export interface LeadSink {
  sendLead(leadId: number): Promise<void>;
  notify(text: string): Promise<void>;
}

export interface CycleContext {
  source: PostSource;
  store: LeadStore;
  deps: ClaudeDeps;
  sink: LeadSink;
  search: SearchConfig;
  /** ISO date-time: only fetch posts published at or after this moment. */
  postedSince?: string;
  now?: () => Date;
}

export interface CycleSummary {
  fetched: number;
  duplicates: number;
  /** Dropped by the free text filter (job ads, job seekers, recruiters, no buyer signal). */
  filtered: number;
  /** Dropped by the Haiku gate. */
  gated: number;
  /** Fully scored by Opus. */
  scored: number;
  leads: number;
  failed: number;
  /** Why the cycle ended early, if it did. */
  stopped?: string;
}

/**
 * One cycle: search, skip posts already seen, then for each new post run the free filter, the Haiku gate,
 * and the Opus score; posts that qualify get a draft and a lead card. Cheap stages come first so Opus
 * only sees likely buyers. Posts are saved before any paid call, so a crash never pays for one twice.
 */
export async function runCycle(ctx: CycleContext): Promise<CycleSummary> {
  const sum: CycleSummary = { fetched: 0, duplicates: 0, filtered: 0, gated: 0, scored: 0, leads: 0, failed: 0 };

  const usage = await ctx.source.monthlyUsage();
  if (usage.limitUsd > 0 && usage.usedUsd >= usage.limitUsd - ctx.search.apifyReserveUsd) {
    sum.stopped = `Apify credit nearly used up ($${usage.usedUsd.toFixed(2)} of $${usage.limitUsd.toFixed(2)})`;
    return sum;
  }

  let posts: LinkedInPost[];
  try {
    posts = await ctx.source.search({
      queries: ctx.search.queries,
      maxPostsPerQuery: ctx.search.maxPostsPerQuery,
      postedSince: ctx.postedSince,
      sortBy: ctx.search.sortBy,
    });
  } catch (err) {
    if (err instanceof ApifyLimitError) {
      sum.stopped = "Apify credit used up";
      return sum;
    }
    throw err;
  }

  const fresh: LinkedInPost[] = [];
  const seenThisCycle = new Set<string>();
  for (const post of posts) {
    sum.fetched++;
    if (seenThisCycle.has(post.id) || ctx.store.hasPost(post.id)) {
      sum.duplicates++;
      continue;
    }
    seenThisCycle.add(post.id);
    fresh.push(post);
  }

  const now = ctx.now ?? (() => new Date());
  for (const post of fresh) {
    if (!prefilter(post).pass) {
      ctx.store.savePost(post);
      sum.filtered++;
      continue;
    }
    const spent = ctx.deps.cap.spentThisMonth();
    const allowed = paceAllowanceUsd(ctx.deps.cap.capUsd, now());
    if (spent >= allowed) {
      // Posts not yet sent to Claude stay unsaved, so a later cycle can still pick them up.
      sum.stopped = `Claude budget pacing ($${spent.toFixed(2)} spent, $${allowed.toFixed(2)} allowed so far this month)`;
      break;
    }
    ctx.store.savePost(post);
    let settled = false;
    try {
      if (!hasProjectBudget(post.text) && !(await gatePost(ctx.deps, post)).buyer) {
        settled = true;
        sum.gated++;
        continue;
      }
      const score = await scorePost(ctx.deps, post);
      settled = true;
      sum.scored++;
      if (!qualifies(score)) continue;
      const draft = await draftReply(ctx.deps, post, score);
      const leadId = ctx.store.createLead(post, score, draft);
      await ctx.sink.sendLead(leadId);
      sum.leads++;
    } catch (err) {
      if (err instanceof SpendCapReachedError) {
        // The cap blocked the post before it got a verdict (a gate "no" or an Opus score), so un-mark it:
        // a later cycle can still score it. Re-running the cheap gate then costs about $0.0001.
        if (!settled) ctx.store.forgetUnscoredPost(post.id);
        sum.stopped = "Claude monthly cap reached";
        break;
      }
      console.error(`post ${post.id} failed:`, err);
      sum.failed++;
    }
  }
  return sum;
}

export function summaryText(s: CycleSummary): string {
  const lead = s.leads === 1 ? "1 lead" : `${s.leads} leads`;
  const fresh = s.fetched - s.duplicates;
  const line = `🔎 Search done: ${s.fetched} posts found, ${fresh} new, ${lead} for you.`;
  const funnel = fresh
    ? `Filtered out: ${s.filtered} by keywords, ${s.gated} by the quick check, ${s.scored - s.leads} after full scoring.`
    : "";
  const extras = [funnel, s.failed ? `${s.failed} failed (see server log).` : "", s.stopped ? `⚠️ Stopped early: ${s.stopped}.` : ""];
  return [line, ...extras.filter(Boolean)].join("\n");
}
