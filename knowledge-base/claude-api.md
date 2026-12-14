# Claude: scoring, drafting and the $160 monthly cap

Office mode uses `triagePost` for a decision and reason. Buyers proceed to Opus, opportunities wait for promotion and irrelevant posts stop. Budgeted project exceptions keep the direct route. The controller supplies `deps.paused`, which serializes paid requests and checks Stop immediately before spending. SpendCap semantics remain unchanged. See [office controller](office-controller.md).

## What it does
Every Claude call goes through `structuredCall(deps, opts)` (`src/claude/structured-call.ts`), where `deps` is `{ client, cap, log }`. That function:
1. checks the monthly spend cap;
2. calls `claude-opus-5-5` through `client.beta.messages.parse`, using a Zod schema so the reply comes back as checked JSON;
3. records the real cost;
4. logs the full call for the dataset (see `dataset.md`);
5. returns the parsed result.

Two features are built on it:
- **Scorer** (`src/claude/scorer.ts`), effort `low`. Decides whether a post is a real paid requirement from a client outside India, and gives it a fit score from 0 to 10. `qualifies()` decides whether the post goes on to drafting.
- **Drafter** (`src/claude/drafter.ts`), effort `high`. Writes a public comment (max 60 words) and a DM (max 120 words) for the user to review and send.

## Buyer screening
Most posts that pass the free checks first go to Haiku for a buyer verdict. As of 2026-12-13, requests with explicit payment and project signals go straight to Opus through the same pacing, cap and dataset log. The scorer distinguishes a specific paid project relayed by an intermediary from a generic promotion. `isProspect()` is for manual review only. See `search-cycle.md` for thresholds and `src/pipeline.test.ts` for the two model paths.

## Spend cap
- The limit is read by `loadConfig()` (`src/config.ts`) from `CLAUDE_MONTHLY_CAP_USD`: default 160, set by the user on 2026-12-09. A bad value stops the app rather than letting it run uncapped. Months are UTC calendar months.
- Before each call, the cap check adds the call's **worst case** (all input written to cache plus a full `max_tokens` of output) to this month's spend. If the total would pass the cap, it throws `SpendCapReachedError` and Claude is never called.
- After each call, the real cost is stored in the SQLite table `claude_spend`. Refusals and malformed replies are recorded too, because Anthropic bills them.
- Prices are in `src/claude/pricing.ts`. A model not in that table (for example one picked by a refusal fallback) is charged at the top price, $10 in / $50 out, so the cap stops early rather than late.
- This cap only covers this app. To protect against every other use of the key, also set a spend limit on the Anthropic Console.

## Conventions
- Post text from LinkedIn is untrusted. Always render it with `renderPostForPrompt`, which wraps it in `<post_text>` tags; both system prompts tell Claude never to follow instructions inside it.
- System prompts are fixed strings with `cache_control`. Don't put dates or post-specific data in them, or the cache stops working.
- Refusal fallbacks are on (`server-side-fallback-2026-07-01`, `fallbacks: "default"`).
- Drafts must never invent clients, case studies or numbers, and must not name past clients (naming hasn't been cleared; see `portfolio.md`).

## Gotchas
- Opus 5.5 can't turn thinking off. Effort is the only control, and its default is `medium`, so always set it explicitly.
- `fit_score` is clamped to 0–10 in code, because the schema doesn't enforce a range.
- `node:sqlite` is built into Node 24, so there's no native module to compile.

## Tests
`src/claude/*.test.ts` use a fake client (`src/test-helpers.ts`) and an in-memory SQLite database, so they make no network calls and cost nothing. They cover pricing, the cap (under the cap, over it, month rollover), refusals, the fallback model's price, the request shape, the `qualifies` rules and how prompts are built.
Not covered yet: a live call against the real API, and checking the quality of Claude's scores and drafts on real posts.

Related: `decisions.md`, `research.md`, `testing.md`.
