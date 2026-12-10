# Search cycle: Apify → free filter → Haiku gate → Opus → Telegram

## What it does
Every 30 minutes (the user's choice, restated on 2026-12-10: "every 30 min"; it briefly ran every 3 hours after the query test), the bot runs one cycle:
1. Asks Apify how much of this month's credit is used. If usage is within $0.25 of the plan limit, it skips the cycle.
2. Runs one harvestapi LinkedIn post search over all queries, **sorted by relevance**, top **100 per query**, covering posts since 5 minutes before the last run started (`lookbackHours` 0.5 is the minimum window). Each post is paid for about once.
3. Drops posts already seen, whether in an earlier cycle (`posts` table) or earlier in this batch.
4. **Free filter** (`src/leads/prefilter.ts`) drops job ads, people looking for work, posts by recruiters (judged by headline) and posts with no sign anyone wants to buy anything. These are saved as seen, at no cost.
5. **Claude budget pacing** check (see below).
6. **Haiku 5.5 gate** (`src/claude/gate.ts`) answers yes or no: does the author want to pay an outside developer, agency or freelancer to build software? About $0.0001 per post. Unclear cases pass.
7. **Opus 5.5** scores the "yes" posts in full (`scorer.ts`). Those that pass `qualifies()` get a draft in the sender's voice, are stored as a lead and are sent as a card.
8. Sends a summary, for example "🔎 Search done: 20 posts found, 15 new, 1 lead for you. Filtered out: 9 by keywords, 4 by the quick check, 1 after full scoring."

`/search` in Telegram runs a cycle immediately.

## How it is structured
- `src/leads/apify.ts`:
  - `ApifyClient.runActor()` starts a run, waits for it to finish and reads the dataset; `monthlyUsage()` reads this month's usage.
  - `ApifyPostSource` runs `harvestapi~linkedin-post-search` with `searchQueries`, `maxPosts` per query, `sortBy` (from the config), `profileScraperMode: short` and `postedLimitDate` (an exact ISO time).
  - `toPost()` maps rows to posts. `author.info` is the headline for people, and the follower count for company pages.
- `src/leads/searches.ts`: `DEFAULT_QUERIES` are the 5 query styles that found the most buyers in the 2026-12-10 test. `loadSearchConfig()` reads the overrides `SEARCH_QUERIES` (separated by `|`), `SEARCH_POSTS_PER_QUERY` (default 20), `SEARCH_EVERY_HOURS` (3), `SEARCH_SORT` (`relevance` or `date`), `SEARCH_LOOKBACK_HOURS` (24) and `APIFY_RESERVE_USD`.
- `src/leads/prefilter.ts`: the free filter.
- `src/claude/gate.ts`: the Haiku gate (`GATE_MODEL` in `structured-call.ts`). Its calls are logged as purpose `gate`.
- `src/pipeline.ts`: `runCycle()` and `summaryText()`.
- `src/scheduler.ts`: `CycleScheduler` passes `postedSince()`, stores `last_cycle_at` in `app_state`, and never runs two cycles at once.
- `src/telegram/run.ts`: one process that polls Telegram and checks once a minute whether a cycle is due.

## Budget sizing (defaults)
- **Apify:** the user said on 2026-12-10 "don't worry about apify credits at all" and "take top 100". The ceiling is 5 × 100 × 48 = 24,000 posts a day (about 48 USD), though 35-minute windows usually hold far fewer. Plan limit at the time: 10 USD. The reserve check stops searches cleanly when credit runs out, and Telegram says so.
- **Claude:** more posts reach the Haiku gate (about 0.0001 USD each). Pacing still keeps automatic Claude spend inside the 160 USD cap.
- **Claude:** the Haiku gate costs about $0.0001 a post, so about $3 a month at full volume. Opus scoring (about $0.005 each) and drafting only run on gate "yes" posts. Pacing caps automatic spending at an even share of $160 plus $10.

## Claude budget pacing
`src/claude/pacing.ts`: automatic Claude spending may only reach an even share of the monthly cap so far, plus $10. Past that, the cycle stops with "Claude budget pacing" in its summary. User-requested rewrites aren't paced. This is separate from the hard cap in `spend-cap.ts`.

## Conventions and rules
- Posts are saved as seen before any paid call. A post the cap blocks before it gets a verdict (a gate "no" or an Opus score) is un-marked (`forgetUnscoredPost`), so a later cycle can still score it.
- Server-side refusal fallbacks are only sent for Opus and Sonnet 5.5. Haiku 5.5 doesn't support them.
- Even a failed or timed-out Apify run's results are kept, because Apify already charged for them.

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

## How it is tested
- `src/leads/apify.test.ts`: row mapping, the exact actor input including `postedLimitDate`, the 24h fallback, keeping partial results, the limit error, usage.
- `src/leads/searches.test.ts`: defaults fit the ~$29 plan, `NOT hiring` present, env overrides, invalid values.
- `src/leads/prefilter.test.ts`: buyers pass; job ads, job seekers, recruiters and posts with no buyer signal are dropped.
- `src/claude/gate.test.ts`: Haiku at low effort, no fallback params, logged as `gate`, priced at Haiku rates.
- `src/pipeline.test.ts`: the full flow with the model order checked; a gate "no" never reaches Opus; the free filter makes no paid call; duplicates; the Apify reserve and limit; the Claude cap keeping posts scorable; pacing; the summary funnel.
- `src/scheduler.test.ts`: first run 2h back, the interval, restarts, the 5-minute overlap, no overlapping cycles.

Related: `telegram.md`, `claude-api.md`, `sender-voice.md`, `dataset.md`, `research.md`.
