# Changelog

## 2026-12-14 — Windows discovery pilot and local controller
**What**: Added the isolated Windows pilot, signed-in discovery, 500 queries, dashboard, shared Stop, resumable triage, manual promotion, verified handoff, encrypted backup and packaging.
**Why**: Eliminate Apify and hosting dependence after migration, avoid routine alerts and preserve useful opportunities.
**Impact**: Production remains on GCP. A separate live launch requires a verified import. Shared buyer filters and review transactions change on a future deployment.
**Files Changed**: .env.example, package.json, deploy/{office-autostart.ps1,package-office.mjs}, discovery-extension/*, extension/{manifest.json,actions.js,runner.js}, docs/office-pc.md, src/office/*, src/claude/{gate,structured-call}.ts, src/leads/{office-queries,prefilter,store} and tests, src/extension/{actions,discovery,runner}.test.js, src/sending/{api,queue} and tests, src/telegram/{bot,card} and tests, knowledge-base/{README,active-context,decisions,testing,changelog,known-issues,office-controller,office-queries,office-backup,chrome-sender,telegram,search-cycle,claude-api,dataset,deployment}.md.
**Tests**: Baseline 238 passed. Final 316 tests across 36 files passed plus typecheck. Checked browser scripts, Windows task preview, archive credential exclusion, imported synthetic data, mocked live startup and local pilot Start and Stop. No live searches, real sends or cloud changes.
**Commit**: Included with the Windows office controller and its tests.

- Read-only replay on 328 historical laptop posts passed 192 for review versus 194 before. It kept all seven known leads. This is not a live lead yield measurement.
- A test harness forced process exit with pending timers and saw a Windows libuv assertion. Repeating with mock timers unreferenced and listeners closed returned code zero.

## 2026-12-14 — Fix automatic DMs lost when Chrome had no window
**What**: When Chrome has no open window, the extension opens a minimised window of its own. A DM that fails before anything is typed is retried later instead of failed. The three lost DMs were re-queued.
**Why**: Every due DM failed with "No current window" (ISSUE-009), so no automatic DM has ever been sent.
**Impact**: The extension must be reloaded (version 0.2.1) on every PC that sends: the user's laptop and the employee's PC from `dist/Acceleret-LinkedIn-Sender.zip`. DM jobs 10, 13 and 16 are due again from 2026-12-14T05:42Z; the server database was backed up first. The bot's code is unchanged; only the extension changed.
**Files Changed**: `extension/runner.js`, `extension/manifest.json`, `src/extension/runner.test.js`, `knowledge-base/{known-issues,chrome-sender,changelog,active-context}.md`.
**Tests**: 3 new runner tests. Full suite 238/238 passes; `tsc` is clean. The no-window test throws without the fix, because the fake `tabs.create` throws.
**Commit**: uncommitted (together with the 2026-12-10 and 2026-12-13 work).

Also reviewed on 2026-12-14: ChatGPT's work of 12–13 Dec (100 queries, quiet searches, /status, /prospects, budget fast path). Its 235 tests pass.
- Apify had used $9.51 of its $10 monthly limit, and the bot stops searching at $9.75 (the reserve check). The user must raise the plan or limit.
- With 100 queries, Apify spend runs about $5–6 a day.

## 2026-12-13 — Expanded LinkedIn searches to 100 queries
**What**: Preserved eight searches and added 92 distinct queries for software buyers across ten groups.
**Why**: The owner asked for broader coverage of paid software work.
**Impact**: Every default search sends 100 queries. Runtime and Apify usage may rise. Schedules, post limits, existing overrides and lead approval rules are unchanged.
**Files Changed**: `src/leads/searches.ts`, `src/leads/searches.test.ts`, `src/leads/apify.test.ts`, `knowledge-base/{active-context,changelog,decisions,search-cycle}.md`.
**Tests**: Both count regressions failed at eight before the change. Focused tests 38/38 passed. Full suite 235/235 and typecheck passed.
**Commit**: Uncommitted working tree.

- Verified that the GCP service started with 100 queries and that the deployed file matched the tested source.
- Server-side simulated HTTP captured all 100 queries for both fresh and discovery searches with zero routine notifications. No extra paid search was started.

## 2026-12-13 — Quiet scheduled searches and recovery of paid software requests
**What**: Added wider discovery, on-demand search status and manual prospects. Fixed dropped freelance requests, silent failed searches and routine Telegram summaries.
**Why**: The live bot reported no leads every half hour while rejecting real paid work before scoring.
**Impact**: More Apify results, some additional full scores and fewer Telegram notifications. Manual prospects do not create drafts, queue actions or change automatic lead thresholds.
**Files Changed**: `src/{pipeline,scheduler}.ts`, `src/claude/scorer.ts`, `src/leads/{apify,prefilter,searches,store}.ts`, `src/telegram/{bot,card,run,search}.ts`, adjacent tests for pipeline, scheduler, leads, bot, card and search, `docs/operator-guide.md`, `knowledge-base/{README,active-context,changelog,claude-api,decisions,known-issues,search-cycle,telegram}.md`.
**Tests**: Baseline 210 passed. Final 233 passed in 30 files and typecheck passed. Tests cover trigger separation, quiet results, warnings, filters, model routing, status and prospect selection and rendering.
**Commit**: Uncommitted working tree.

- Verified the live GCP service and deployed file contents with scoped releases and rollback copies. No changes to credentials, schema, sender or approval settings.
- First 24-hour run returned 102 posts including 52 new and zero automatic leads. A transient Telegram polling reset occurred and a read-only Telegram API check succeeded.
- Two previously missed paid projects received full logged scores without replaying the whole dataset. A read-only check of the deployed handlers using a capture transport rendered five LinkedIn links, including both projects. No test messages were sent.

## 2026-12-10 — Moved to GCP; handover docs
**What**: The bot now runs on the GCP VM `linkedin-bot` (project `acceleret-linkedin-bot`) as a systemd service, behind Caddy HTTPS at `https://34-14-213-10.sslip.io`, with daily disk snapshots. The database and settings were migrated from the laptop.
- The extension points at the server; its manifest is 0.2.0 and adds the host permission.
- `sender:setup` accepts `--api-url`.
- Group-chat commands (`/cmd@bot`) are understood.
- New operator guide and deployment notes.

**Why**: The user wants nothing to depend on Claude or their PC, and is handing operation to an employee tomorrow.
**Impact**: The laptop must not run the bot. The employee's Chrome (with `dist/Acceleret-LinkedIn-Sender.zip`, which contains the token) does the sending. Approved items queue while that Chrome is closed.
**Files Changed**:
- Deploy: `deploy/{server-setup.sh,linkedin-bot.service,Caddyfile,deploy.ps1}`, `.gitattributes`.
- Extension: `extension/manifest.json`.
- Code: `src/sending/setup-cli.ts`, `src/telegram/bot.ts` + test.
- Docs: `docs/operator-guide.md`, `knowledge-base/{deployment (new),README,decisions,changelog,active-context}.md`.

**Tests**: 210/210 pass; `tsc --noEmit` clean. New: a group-command test. Verified live:
- the service is active and logs "Lead bot running";
- HTTPS health returns 200 with the token, 401 without, 403 from a web origin;
- `deploy.ps1` ran end to end and the server runs the new code.

Not yet verified: the extension polling the server from a real Chrome (the user must reload it).
**Commit**: not committed yet

## 2026-12-10 — Network time limits and retries (ISSUE-005)
**What**: Every Apify and Telegram request now has a time limit. Connection drops are retried where that's safe (never when starting an Apify run). Each search waits on Apify for at most 15 minutes.
**Why**: A `/search` reply was lost to a connection reset, and calls had no timeouts.
**Impact**: Fewer lost messages on a flaky line; a rare duplicate Telegram message is possible. New `src/net.ts`; `TelegramApi` takes an optional `pause` as its 3rd argument.
**Files Changed**: `src/net.ts` + test, `src/leads/apify.ts` + test, `src/telegram/api.ts` + new `api.test.ts`, `knowledge-base/{known-issues,changelog}.md`
**Tests**: 209/209 pass; `tsc --noEmit` clean. Bot restarted.
**Commit**: not committed yet

## 2026-12-10 — Connect under "More" (ISSUE-004)
**What**: Connection requests on creator profiles: exact-person matching (never sidebar suggestions), a full mouse press on the menu item, wider invitation-window detection, and confirmation via notice or Pending under More. A new `NO_DIALOG` error is reported when nothing opens.
**Why**: Sana Altaf's retry reported UNCONFIRMED and nothing was sent; reading her live profile showed the cause.
**Impact**: The user must reload the extension. Sending is paused until then (`/resume` after reloading).
**Files Changed**: `extension/actions.js`, `src/extension/actions.test.js`, `knowledge-base/{known-issues,changelog}.md`
**Tests**: 198/198 pass; `tsc --noEmit` clean. 3 new tests modelled on her real page all fail on the previous version.
**Commit**: not committed yet

## 2026-12-10 — Automatic DM after acceptance; fix connection-request dialog
**What**: Approving a lead with a personal profile now also queues the DM. The extension checks the user's connections list (first after about 2 hours, then every 3 hours) and sends the DM once they accept, then verifies it. It gives up after 14 days with a Telegram note. Also fixed ISSUE-003 (hidden dialogs caused NO_SEND) and treats an existing 1st-degree connection as done.
**Why**: The user asked to automate the DM after acceptance. The NO_SEND failure was reported by the user from Telegram.
**Impact**:
- New `dm` jobs and new limits `dmFirstCheckHours`, `dmRecheckHours`, `dmMaxWaitDays`.
- New methods `defer()` and `limitsInfo()`; summary field `waitingForAccept`.
- Results can carry `waiting`. Dependents are cancelled recursively.
- The extension gets three new page actions (`connected`, `dm_prepare`, `dm`) and `tabs.update` navigation.
- Telegram wording on Approve and in `/queue` changed.
- The user must reload the extension.

**Files Changed**: `extension/{actions,runner,popup}.js`, `src/sending/{queue,api}.ts` + tests, `src/telegram/bot.ts` + test, `src/extension/{actions,runner}.test.js`, `knowledge-base/{chrome-sender,known-issues,changelog,active-context}.md`
**Tests**: 195/195 pass; `tsc --noEmit` clean. Updated deliberately:
- queue: the enqueue list now includes `dm`; cancel counts; summary;
- bot: Approve text and `/queue` text;
- runner: the report includes `waiting`.

New tests:
- page script: hidden-dialog regression (fails on the old code), late dialog buttons, already 1st degree, connections match, `dm_prepare` 1st vs 2nd, DM send, dry run, no double send, UNCONFIRMED;
- runner: three-step DM, waiting continues, refuses non-LinkedIn compose links;
- queue: DM timing, defer, 14-day expiry, cascade;
- API: quiet defer;
- bot: NOT_ACCEPTED and DM failure.

Live: the connections, profile and compose pages were read read-only in the user's Chrome; Sana Altaf's connection request and DM were re-queued; bot restarted.
**Commit**: not committed yet

## 2026-12-10 — Searches every 30 minutes, top 100 per query
**What**: Searches run every 30 minutes, sorted by relevance, taking the top 100 posts per query from posts since the last run (5-minute overlap). Before this: every 3 hours, 24-hour window, 20 per query.
**Why**: The user asked for 30-minute searches, then said not to limit by Apify cost and to take the top 100.
**Impact**: Much higher Apify use; credit can run out quickly, and searches then pause with a Telegram notice. More Haiku gate calls; Claude stays paced under 160 USD. Defaults: `SEARCH_EVERY_HOURS` 0.5, `SEARCH_POSTS_PER_QUERY` 100, `SEARCH_LOOKBACK_HOURS` 0.5.
**Files Changed**: `src/leads/searches.ts` + test, `knowledge-base/{search-cycle,changelog}.md`
**Tests**: 176/176 pass; `tsc --noEmit` clean. The defaults test was changed deliberately to the user's new settings. Live: one 30-minute cycle at 5 per query found 25 posts, 1 scored, 0 leads. Then the bot restarted at 100 per query, re-covering the window from 08:31 UTC.
**Commit**: not committed yet

## 2026-12-10 — First live sends; fix false "unconfirmed" comment check
**What**: The first 4 real comments went out: Blake Wisz, Meet Malhi and GROWTHS LABS were confirmed. Project Wire was reported UNCONFIRMED but was live, so the comment check is fixed (ISSUE-002).
**Why**: The check missed comment text nested inside other elements.
**Impact**: Fewer false "check before posting by hand" messages. The user must reload the extension to get it.
**Files Changed**: `extension/actions.js`, `src/extension/actions.test.js`, `knowledge-base/{known-issues,changelog}.md`
**Tests**: 176/176 pass. The new regression test fails on the old code and passes with the fix. Live: the Project Wire post was checked read-only in the user's Chrome and the comment is there; job 3 corrected to `sent`, and the user was told in Telegram.
**Commit**: not committed yet

## 2026-12-10 — Approved actions go out together
**What**: Removed the 4-minute gap between LinkedIn actions (`minGapMinutes` is now 0). The extension performs every due action in one poll instead of one per minute.
**Why**: The user: volume is low, so send them together, within about a minute.
**Impact**: Approving several leads posts their comments back to back (each takes about 10–20 seconds of page work). The daily caps and one-at-a-time still apply. The 5-minute delay before a connection request is unchanged. The user must click reload on the extension in `chrome://extensions` to load the new `runner.js`.
**Files Changed**: `src/sending/queue.ts` + test, `extension/runner.js`, `src/extension/runner.test.js`, `knowledge-base/{chrome-sender,changelog}.md`
**Tests**: 175/175 pass; `tsc --noEmit` clean. The spacing test was changed deliberately: it now sets a 4-minute gap explicitly, and a new test checks that the default allows back-to-back sends. Runner: all due actions in one poll; stops after a failure. Bot restarted.
**Commit**: not committed yet

## 2026-12-10 — Drafts sound like an established company and cite real work
**What**:
- The drafting prompt now states Acceleret is an established company, 5 years in business with a lot of shipped work.
- It forbids underselling and overselling, and asks for a clear next-step offer.
- It gives the drafter the sender's LinkedIn experience and own posts, so it can cite real work.

The 4 open leads were re-drafted and re-sent to Telegram.

**Why**: The user said the drafts sounded underconfident. The prompt itself had said "a small senior team from India", and the drafts repeated it.
**Impact**:
- The drafting system prompt changed. Prompt versions in the dataset change too, by design.
- `drafterSystem(voice?, background?)`; `ClaudeDeps.background`; `SenderStore.active()` now returns `background`; new `COMPANY_FACTS`.
- The "don't name past clients" rule is replaced: drafts may cite work from the sender's own posts.

**Files Changed**: `src/claude/{drafter,structured-call}.ts`, `drafter.test.ts`, `src/sender/store.ts`, `refresh.test.ts`, `src/app.ts`, `knowledge-base/{sender-voice,changelog,active-context}.md`
**Tests**: 172/172 pass; `tsc --noEmit` clean. New tests: the tone facts and rules are in the prompt and the old line is gone; the background is in the prompt and used when drafting; `senderBackground` formatting and parse failure. Live: 4 leads re-drafted ($0.17 of Claude). The new DMs drop "small team" and hedging, end with "Let's do a 15-minute call", and cite Kliently, The Travel Nexus and Da Wedding. Bot restarted.
**Commit**: not committed yet

## 2026-12-10 — Chrome sender extension; drafts in the user's voice
**What**: Approve in Telegram now queues the comment and a connection request. A new Chrome extension (`extension/`) performs them from the user's logged-in Chrome and reports back. Added `/pause`, `/resume` and `/queue`. The drafting voice now comes from the user's own profile (Shivanshu Mishra, Co-Founder at Acceleret; 6 posts read).
**Why**: The user asked for one-tap sending ("Option B, optimised"), then for the extension to be built.
**Impact**:
- With `SENDER_API_TOKEN` set, Approve no longer sends the comment as copy-paste text; it queues it (the DM text is still sent).
- The bot opens a local API on `127.0.0.1:47615`.
- New: dev dependency `jsdom`, script `npm run sender:setup`, gitignored `extension/config.local.json`.
- Queue: `requeue` and `cancelLead`. API: `onResult(job, info)` with `dryRun` and `detail`. `LeadBot` takes an optional 7th argument, `SendQueue`.
**Files Changed**:
- Extension: `extension/{manifest.json,background.js,runner.js,actions.js,popup.html,popup.js}`.
- Sending: `src/sending/{queue,api,setup-cli}.ts` + tests.
- Bot: `src/telegram/{bot,run}.ts`, `bot.test.ts`.
- Tests: `src/extension/{actions,runner}.test.js`.
- Config: `package.json`, `.gitignore`, `.env.example`.
- Knowledge base: `chrome-sender` (new), `decisions`, `changelog`, `active-context`, `testing`, `README`.

**Tests**: 167/167 pass; `tsc --noEmit` clean. New: 17 extension tests (jsdom page fixtures modelled on LinkedIn's live structure, read read-only in the user's Chrome), 9 bot sending tests, queue requeue/cancel tests, API dry-run and notification-failure tests, and token setup tests. Live: the bot restarted with the sender API; it answered 200 with the token, 401 without it and 403 from a web-page origin. Not yet verified: the extension on real LinkedIn pages. That is the dry run with the user.
**Commit**: not committed yet

## 2026-12-10 — Looser qualifying rule
**What**: `qualifies()` now rejects only clients judged to be in India (`client_country` IN); an unknown location passes. The minimum fit dropped from 7 to 6, and poster type "other" qualifies at fit 8 or more.
**Why**: Strong posts were being dropped: a USD 150K US RFP (poster "other"), a GBP 22K UK build (fit 6) and a custom transport management system build (country unknown). Short LinkedIn profiles rarely show a location. The user approved.
**Impact**: More leads reach Telegram; expect some with an unknown location. `DEFAULT_MIN_FIT` is now 6; `OTHER_POSTER_MIN_FIT` is 8. The scorer prompt and schema are unchanged, so dataset rows stay comparable.
**Files Changed**: `src/claude/scorer.ts`, `src/claude/scorer.test.ts`, `knowledge-base/{search-cycle,changelog,active-context}.md`
**Tests**: 134/134 pass; `tsc --noEmit` clean. The threshold test was changed deliberately (fit 6 now passes). Added tests: an unknown location passes; lowercase "in" with low confidence is still rejected; "other" passes at 8 and fails at 7. Live: re-applied to 39 already-scored posts (no re-scoring), 3 newly qualified, and those 3 were drafted and sent to Telegram. Bot restarted.
**Commit**: not committed yet

## 2026-12-10 — Search by relevance over the last 24h, every 3 hours
**What**: Searches are now sorted by relevance over the last 24 hours, every 3 hours, with 20 posts per query. The 5 query styles that found the most buyers in a measured test replace the old 6.
**Why**: Live runs (newest first, 3 posts per query) found 0 buyers in 47 posts. LinkedIn matches quotes loosely, so newest-first returns noise. The test found about 7 genuine buyers per 160 posts with relevance sorting. The user approved the switch.
**Impact**: Up to 800 posts a day (about 1.60 USD); repeats across overlapping windows cost Apify but no Claude. New settings: `SearchConfig.sortBy` and `lookbackHours`, `SearchParams.sortBy`, and `CycleScheduler`'s optional 5th argument `lookbackHours`. Env: `SEARCH_SORT`, `SEARCH_LOOKBACK_HOURS`.
**Files Changed**: `src/leads/{searches,apify}.ts` + tests, `src/pipeline.ts` + test, `src/scheduler.ts` + test, `src/telegram/run.ts`, `knowledge-base/{search-cycle,changelog,decisions,active-context}.md`
**Tests**: 132/132 pass (including the not-yet-wired `src/sending/` queue and API tests); `tsc --noEmit` clean. The search defaults test was changed deliberately to the new defaults. Added: a sort env override and rejection test, a lookback-window scheduler test, and a check that the actor input carries `sortBy`. Live: the restarted bot's first cycle fetched 100 posts (89 new, 41 filtered, 43 gated, 5 scored, 0 leads). The test's 30 Haiku-yes posts went through Opus: 1 lead was sent to Telegram (the iOS app).
**Commit**: not committed yet

- Also added that day (written, tested, not wired in): author profile links are stored (`posts.author_url`), and the `src/sending/` queue and local API for a future Chrome sending extension. The user asked to hold that build.

## 2026-12-10 — Searches every 30 minutes; bot started
**What**: The default search interval changed from 1 hour to 30 minutes. The bot was started on the user's go-ahead, on the free Apify plan.
**Why**: The user asked for 30 minutes and said to run on the free plan until it runs out.
**Impact**: Up to 864 posts a day from Apify (about 1.73 USD a day at the ceiling), so the free credit lasts about 3 days. The reserve check then pauses searches.
**Files Changed**: `src/leads/searches.ts` + test, `knowledge-base/{search-cycle,changelog,active-context}.md`
**Tests**: 112/112 pass; `tsc --noEmit` clean. The defaults test changed deliberately: the old "fits a 29 USD plan" assertion no longer holds at 30 minutes, which is the user's choice. A test for fractional hours was added.
**Commit**: not committed yet

## 2026-12-09 — harvestapi search, free filter and Haiku gate before Opus
**What**: Replaced the monkey.d.scraping source with harvestapi. LinkedIn queries now use `NOT hiring`, and each run only fetches posts since the last run (exact time, 5-minute overlap). Posts then go through a free text filter and a Haiku 5.5 yes/no gate before the Opus score.
**Why**: Live measurements showed the old source saw about 21 posts a week. The new one sees about 60 an hour, mostly noise, so cheap stages must run before Opus to stay inside the budget. The user approved the plan.
**Impact**: `SearchConfig` is now `{ queries, maxPostsPerQuery, everyHours, apifyReserveUsd }`; markets and keywords are gone; the env names are `SEARCH_QUERIES` and `SEARCH_POSTS_PER_QUERY`. `structuredCall` takes an optional `model` and only sends refusal fallbacks for Opus and Sonnet. The cycle summary shows a filtering funnel. A post blocked by the cap before any verdict stays scorable. **The bot is stopped**: per the user, it starts on 2026-12-10 after 10:30 IST, when they ask.
**Files Changed**: `src/leads/{apify,searches,prefilter}.ts` + tests, `src/claude/{gate}.ts` + test, `src/claude/structured-call.ts`, `src/pipeline.ts` + test, `src/scheduler.ts` + test, `src/telegram/run.ts`, `knowledge-base/{search-cycle,decisions,changelog,active-context}.md`
**Tests**: 111/111 pass; `tsc --noEmit` clean. Rewritten for the new source: apify, searches, pipeline and scheduler tests. New: prefilter and gate tests, plus a pipeline test that the cap blocking Opus after the gate keeps the post scorable (it failed before the fix). Live checks without starting the bot: the free filter on 60 real posts dropped 29; one Haiku gate call worked with structured output and no fallbacks ($0.00012).
**Commit**: not committed yet

## 2026-12-09 — Wider search, Claude budget pacing, cap-blocked posts no longer lost
**What**: Widened the search to 17 phrases (15 exact, 2 all-words) at 3 posts each. Added pacing so automatic Claude spend can't run more than $10 ahead of an even monthly pace. Fixed a bug where a post blocked by the spend cap stayed marked as seen and was never scored. Dropped night mode.
**Why**: The first cycles found only 7 posts. Wider search means more Claude scoring, so pacing protects the $160 from being spent in the first week. The user agreed night mode means nothing without an automatic sender.
**Impact**: More Apify and Claude use per cycle, bounded by the Apify reserve and by pacing. Cycle summaries can now say "Stopped early: Claude budget pacing". `LeadStore.forgetUnscoredPost` removes only a just-saved post with no lead.
**Files Changed**: `src/leads/searches.ts` + test, `src/claude/pacing.ts` + test (new), `src/pipeline.ts` + test, `src/leads/store.ts`, `knowledge-base/{search-cycle,active-context,changelog}.md`
**Tests**: 103/103 pass; `tsc --noEmit` clean. New: pacing math, a pipeline pause on pacing, and a regression test for the cap-blocked post (it fails without the fix: post "a" stayed marked as seen). The searches defaults test was updated for 3 posts per phrase. Live: the bot was restarted and a wider cycle forced on 2026-12-09.
**Commit**: not committed yet

## 2026-12-09 — Drafts in the sender's own voice (/profile); searches every hour
**What**: `/profile <link>` reads a public LinkedIn profile and up to 50 own posts through Apify. Claude builds a voice profile from them, and every draft and rewrite is then written as that person. Searches now run every hour instead of every 8.
**Why**: The user found Claude knew nothing about who sends the messages ("make it read my account completely"), and asked for hourly searches.
**Impact**: The drafting system prompt now depends on the active voice; generic until `/profile` is run. New `sender_profiles` table. The revise prompt tag was renamed `<founder_instructions>` → `<sender_instructions>` (test updated deliberately). The `ApifyClient` run, wait and read flow is now shared by all scrapers. The search window is tighter for short intervals: the last run's day instead of the day before.
**Files Changed**: `src/sender/{linkedin-account,store,refresh,fixtures}.ts` + tests, `src/claude/voice.ts` + test, `src/claude/{drafter,structured-call}.ts`, `src/leads/{apify,searches}.ts`, `src/scheduler.ts`, `src/app.ts`, `src/db.ts`, `src/telegram/{bot,run}.ts`, tests for searches, scheduler, drafter and bot, `knowledge-base/{sender-voice,search-cycle,README,changelog,active-context}.md`
**Tests**: 100/100 pass; `tsc --noEmit` clean. The searches default test changed deliberately: it used to cap theoretical volume at 10k/month, which hourly can't meet by design; it now checks the defaults, and the Apify usage check is what keeps spend within the credit. Live: the bot restarted with hourly cycles. `/profile` hasn't run on a real account yet (waiting for the link).
**Commit**: not committed yet

## 2026-12-09 — Automatic LinkedIn search every 8 hours
**What**: The bot searches LinkedIn through Apify every 8h (7 markets × 8 phrases), skips posts it has seen, scores new ones with Claude, and sends qualifying leads to Telegram with a summary. `/search` runs a cycle immediately.
**Why**: This makes leads arrive without anyone asking for them.
**Impact**: `npm run bot` now also runs searches, and spends Apify and Claude credit on its own. New `app_state` table; new `posts.search_region` column, added to existing databases automatically. The scorer prompt treats the search market as weak evidence, which gives it a new prompt version.
**Files Changed**: `src/leads/{apify,searches}.ts` + tests, `src/pipeline.ts` + test, `src/scheduler.ts` + test, `src/db.ts` (+ `db.test.ts`), `src/leads/{post,store}.ts`, `src/claude/scorer.ts`, `src/telegram/{bot,run}.ts`, `src/telegram/bot.test.ts`, `src/test-helpers.ts` (fake Claude can return a sequence), `knowledge-base/{search-cycle,README,changelog,active-context}.md`
**Tests**: Added 24 tests. `npm test` 83/83 pass; `tsc --noEmit` clean. Live: the bot was restarted with the scheduler, and its first real cycle started on 2026-12-09.
**Commit**: not committed yet

## 2026-12-09 — Telegram review bot with approve, don't respond and edit
**What**: Leads arrive in Telegram as cards with ✅ Approve, 🚫 Don't respond and ✏️ Edit. On Edit, the user types changes and Claude rewrites the draft, then a new card arrives for approval.
**Why**: The user wants to review and steer drafts from their phone, and every decision becomes training and evaluation data.
**Impact**: New tables `posts`, `leads`, `drafts` and `lead_events`, created automatically. New `npm run bot`. `reviseDraft` adds a `revise` purpose to the dataset.
**Files Changed**: `src/telegram/{api,card,bot,run}.ts` + tests, `src/leads/{store,fixtures}.ts` + `store.test.ts`, `src/app.ts`, `src/config.ts` (`loadTelegramConfig`) + test, `src/claude/drafter.ts` (`reviseDraft`) + test, `src/db.ts`, `package.json`, `knowledge-base/{telegram,README,active-context,changelog}.md`
**Tests**: Added 23 tests (bot flows, cards, store, Telegram config, revise). `npm test` 59/59 pass; `tsc --noEmit` clean. Manual live check: a real post was drafted by Claude (~$0.03) and its card sent to the owner's Telegram, with the bot running locally.
**Commit**: `efe282b`

- Moved shared test samples to `src/leads/fixtures.ts`. Importing them from a test file had made Vitest run that file's tests twice.

## 2026-12-09 — Keep every Claude call as a dataset
**What**: Every Claude call's full input, output, prompt version, model and cost is stored. Added a JSONL export.
**Why**: The user wants all scoring data kept, so a cheaper model can be tested, and possibly trained, before a later switch.
**Impact**: `structuredCall`, `scorePost` and `draftReply` now take one `deps` object (`{ client, cap, log }`) instead of `(client, cap)`. New tables `prompts` and `claude_calls`; existing databases gain them automatically on start.
**Files Changed**: `src/claude/call-log.ts` (new), `src/claude/structured-call.ts`, `src/claude/scorer.ts`, `src/claude/drafter.ts`, `src/db.ts`, `src/dataset/export.ts` + `export-cli.ts` + `export.test.ts` (new), `src/test-helpers.ts`, tests for scorer/drafter/structured-call, `package.json` (`export:dataset`), `knowledge-base/{dataset,README,claude-api,testing,decisions,active-context}.md`
**Tests**: Added 7 tests (logging of success, refusal and cap-blocked calls; prompt versioning; storing each prompt once; filtering; JSONL export). `npm test` 36/36 pass; `tsc --noEmit` clean; `npm run export:dataset` runs against the real database.
**Commit**: `b9be524`

## 2026-12-09 — Claude core: scorer, drafter, $160 monthly cap
**What**: TypeScript scaffold plus Claude scoring, drafting and a hard monthly spend cap
**Why**: The user decided on a custom app with Opus 5.5, covered by the $200/month credit, and asked for a $160 cap
**Impact**: First code in the repo. Every Claude call must go through `structuredCall`.
**Files Changed**: `package.json`, `package-lock.json`, `tsconfig.json`, `.env.example`, `.gitignore`, `src/claude/{pricing,spend-cap,structured-call,scorer,drafter}.ts` and their tests, `src/leads/post.ts`, `src/config.ts` (+ test), `src/db.ts`, `src/test-helpers.ts`, `knowledge-base/*`
**Tests**: Added 29 unit tests (config cap parsing, pricing, cap allowed/blocked/month rollover, refusal billing, fallback pricing, request shape, `qualifies` rules, prompt fencing). `npm test` 29/29 pass; `tsc --noEmit` clean. No live API call yet: no key is configured.
**Commit**: `00eba6a`

- Decisions recorded: custom app instead of n8n; human approval; Opus 5.5; Apify; clients outside India; Vitest
- Added `claude-api.md` and `testing.md` to the knowledge base

## 2026-12-09 — Project setup, portfolio and research
**What**: Linked the folder to GitHub; started the knowledge base; added a problem-first portfolio and LinkedIn automation research
**Why**: Groundwork before building the outreach bot
**Impact**: None (docs only)
**Files Changed**: `.gitignore`, `knowledge-base/{README,active-context,decisions,known-issues,changelog,portfolio,research}.md`
**Tests**: No automated test: docs only. Checked the GitHub connection with `git ls-remote origin`.
**Commit**: `00eba6a`
