# Search cycle: Apify → free filter → Haiku gate → Opus → Telegram

This page describes GCP. The [office controller](office-controller.md) has a signed-in source, [500 queries](office-queries.md), three-way Haiku triage, durable reviews and promotable prospects. Both use a shared local filter. A hiring tag alone does not exclude a buyer request.

## What it does
The service checks fresh posts every 30 minutes. Every six hours it also searches a full day by relevance, so posts that appear late can be found. Both searches use the same pipeline.
1. Asks Apify how much of this month's credit is used. If usage is within $0.25 of the plan limit, it skips the cycle.
2. Runs one harvestapi search across the configured queries. Regular runs request up to 100 results per query since five minutes before the last regular or manual start, with a 30-minute minimum window. The wider search requests up to 20 per query over 24 hours or the configured maximum if lower.
3. Drops posts already seen, whether in an earlier cycle (`posts` table) or earlier in this batch.
4. **Free filter** (`src/leads/prefilter.ts`) drops job ads, people looking for work, posts by recruiters (judged by headline) and posts with no sign anyone wants to buy anything. These are saved as seen, at no cost.
5. **Claude budget pacing** check (see below).
6. **Haiku 5.5 gate** (`src/claude/gate.ts`) checks for buyer intent. Requests passing the free checks with software, project and fixed-price or explicit budget signals (`hasProjectBudget`) go directly to full scoring. A third party can advertise a real project even if the author is not the buyer.
7. **Opus 5.5** scores the gate positives and those paid requests in full (`scorer.ts`). Those that pass `qualifies()` get a draft in the sender's voice, are stored as a lead and are sent as a card.
8. Stores the latest report for `/status`. Scheduled runs send cards and warnings only. Manual `/search` also sends the summary. See `telegram.md` for warning suppression and owner access.

The wider search runs when relevance sorting is active and the configured minimum lookback is under 24 hours. Regular runs have priority. The first eligible scheduler tick after deployment runs discovery if no prior discovery timestamp exists.

## How it is structured
- `src/leads/apify.ts`:
  - `ApifyClient.runActor()` starts a run, waits for it to finish and reads the dataset; `monthlyUsage()` reads this month's usage.
  - `ApifyPostSource` runs `harvestapi~linkedin-post-search` with `searchQueries`, `maxPosts` per query, `sortBy` (from the config), `profileScraperMode: short` and `postedLimitDate` (an exact ISO time).
  - `toPost()` maps rows to posts. `author.info` is the headline for people, and the follower count for company pages.
- `src/leads/searches.ts` defines 100 distinct queries in ten groups. The original eight remain first. The additions cover websites, commerce, mobile apps, SaaS, business systems, integrations, AI, industry-specific builds, outsourcing and maintenance. Fresh, manual and discovery searches pass the full list to one actor run each.
- A nonempty `SEARCH_QUERIES` override (separated by `|`) replaces the default list. Other settings include `SEARCH_POSTS_PER_QUERY` (100), `SEARCH_EVERY_HOURS` (0.5), `SEARCH_SORT` (`relevance` or `date`), `SEARCH_LOOKBACK_HOURS` (0.5) and `APIFY_RESERVE_USD` (0.25).
- `src/leads/prefilter.ts` normalizes typography and whitespace for matching. A post under 40 characters can pass if it names a software need and has a buyer signal. Procurement and outsourcing terms count. "Actively looking" and "years of experience" alone no longer imply job hunting or employment. Existing posts remain deduplicated, including those previously rejected.
- `src/claude/gate.ts`: the Haiku gate (`GATE_MODEL` in `structured-call.ts`). Its calls are logged as purpose `gate`.
- `src/pipeline.ts`: `runCycle()` and `summaryText()`.
- `src/scheduler.ts` maintains separate start times in `app_state` (`last_cycle_at` and `last_discovery_at`) with one shared lock. Discovery never advances the regular search window. A long cycle may delay the next one.
- `src/telegram/run.ts`: one process that polls Telegram and checks once a minute whether a cycle is due.

## Budget sizing (defaults)
- **Apify** can bill repeat appearances before local deduplication. The 100 queries request up to 10,000 rows on a fresh run or 2,000 on discovery. These are theoretical maxima. The reserve is checked before the run and cannot bound the exact charge of an in-progress run.
- **Claude:** more posts reach the Haiku gate (about 0.0001 USD each). Pacing still keeps automatic Claude spend inside the 160 USD cap.

## Claude budget pacing
`src/claude/pacing.ts`: automatic Claude spending may only reach an even share of the monthly cap so far, plus $10. Past that, the cycle stops with "Claude budget pacing" in its summary. User-requested rewrites aren't paced. This is separate from the hard cap in `spend-cap.ts`.

## Conventions and rules
- Posts are saved as seen before any paid call. A post the cap blocks before it gets a verdict (a gate "no" or an Opus score) is un-marked (`forgetUnscoredPost`), so a later cycle can still score it.
- Server-side refusal fallbacks are only sent for Opus and Sonnet 5.5. Haiku 5.5 doesn't support them.
- Partial results from a failed or timed-out Apify run are kept. With zero rows and a non-success status the client raises an error so an outage cannot masquerade as an empty search.

## Known gotchas
- `ApifyLimitError` detection (HTTP 402, or an error type about usage, limits or credit) is **assumed**, not yet observed. The pre-cycle usage check is the main guard.
- The free filter's buyer-signal check is loose, so many off-topic posts still reach the gate; that's cheap. On 60 real posts it dropped 29 (15 job ads, 7 job seekers, 4 recruiters, 3 with no buyer signal).
- Two copies of the bot conflict: run only one.

## Volume findings (live measurements, 2026-12-09)
- **monkey.d.scraping (the old source):** 4 broad phrases, worldwide, over 7 days returned only **21 posts**. It sees a small slice of LinkedIn. Replaced.
- **harvestapi:** **60 posts from the last hour in 8 seconds** from 3 queries, but relevance is poor. Genuine buyer posts are rare, which is why the filter → gate → Opus stages exist.
- The live Haiku gate correctly rejected a vendor promoting their platform, for $0.00012.

## Query test (2026-12-10)
Why: 5 live cycles (newest first, 3 posts per query, every 30 minutes) found 47 posts and 0 buyers, while a real buyer (an iOS app needing a developer) posted that day and was never fetched.
- **LinkedIn doesn't honour quotes reliably:** only about 1 in 5 results contained the quoted phrase. So "newest first" returns the newest *loose* matches, almost all noise. Relevance sorting puts real matches first.
- **The test:** 8 query styles, 20 posts each, past week, relevance, all judged by the Haiku gate (Apify about 0.32 USD, Claude about 0.01 USD). Haiku "yes" out of 20:
  - "looking for a freelance developer" style: 10
  - "looking for a developer": 8
  - the same with founder authors (`authorKeywords`): 5, mostly Indian and equity-only
  - plain sentence: 3
  - "recommend a developer": 3
  - "looking for an agency": 1
  - "anyone who can build": 1
  - "build an MVP": 0
- **Quality:** a manual read of the 30 "yes" posts found about 7 genuine leads, about 8 doubtful and about 15 not a fit. Expect about 1 good lead a day; most were 1 to 5 days old when found.
- **Opus result:** only 1 of the 30 qualified. Strong posts were dropped by `qualifies()` rather than for being weak:
  - a USD 150K US RFP: fit 8, `poster_type` other;
  - a trucking founder's custom transport management system and driver app: fit 6, country unknown;
  - in the first live relevance cycle, a GBP 22K UK build via an intermediary: fit 6.

  Most posts have no author location in the short profile, so `outside_india` was false. **Loosened the same day at the user's request** (see below).
- Not useful: Google `site:linkedin.com/posts` (returned no posts); the `authorKeywords` founder filter.
- Results file (temporary): the session scratchpad `query-lab.json`.

## Qualifying rule (`qualifies()` in `src/claude/scorer.ts`, since 2026-12-10)
A scored post becomes a lead when all of these hold:
- it is a real requirement and not `not_software`;
- `client_country` is not `IN`, so an unknown location passes;
- the poster is a direct client or agency partner with fit ≥ 6, or poster type `other` (for example a page relaying a project or RFP) with fit ≥ 8.

Recruiters, job seekers and vendors never qualify. `outside_india` is still scored and stored, but no longer required. Re-applied to the 39 already-scored posts, the new rule added exactly 3 leads (the US RFP, the UK build and the transport management system) and nothing else.

## On-demand prospects
`/prospects` is read-only. `src/leads/store.ts` selects the most recent full non-null score per post from `claude_calls`, excludes every post already in `leads`, checks LinkedIn post URLs and collapses repeated text. It uses the last 72 hours of publication dates, falling back to first-seen time if missing. Newest first, up to five. The screen cannot recover posts dropped before scoring.

`isProspect()` uses the same requirement, software, geography and poster rules as `qualifies()`, with minimum fit 5 for clients and agencies or 6 for other sources (5 for a concrete project with explicit payment terms). Only the existing higher thresholds can trigger automatic cards. A country can be unknown and the posting may have closed. Check the original before responding.

## How it is tested
- `src/leads/apify.test.ts`: row mapping, the exact actor input including `postedLimitDate`, the 24h fallback, keeping partial results, the limit error, usage.
- `src/leads/searches.test.ts` covers 100 normalized unique queries, balanced quotes, query intent, defaults, overrides and invalid values. `src/leads/apify.test.ts` checks the full list reaches the actor input at both per-query limits using fake HTTP responses.
- `src/leads/prefilter.test.ts`: buyers pass; job ads, job seekers, recruiters and posts with no buyer signal are dropped.
- `src/claude/gate.test.ts`: Haiku at low effort, no fallback params, logged as `gate`, priced at Haiku rates.
- `src/pipeline.test.ts`: the full flow with the model order checked; a gate "no" never reaches Opus; the free filter makes no paid call; duplicates; the Apify reserve and limit; the Claude cap keeping posts scorable; pacing; the summary funnel.
- `src/scheduler.test.ts` checks the two clocks, triggers and shared lock. `src/telegram/search.test.ts` runs the pipeline with fake services to check discovery caps, deduplication, alerts and manual summaries. Run `npm test -- src/scheduler.test.ts src/telegram/search.test.ts src/leads src/pipeline.test.ts`. Unit tests cannot establish buyer yield.

Related: `telegram.md`, `claude-api.md`, `sender-voice.md`, `dataset.md`, `research.md`.
