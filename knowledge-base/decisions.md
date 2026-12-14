# Decisions

## Decision: Separate the Windows pilot from live operation
**Date**: 2026-12-14
**Status**: Accepted
**Context**: Eliminate Apify and hosting costs without losing the live queue.
**Decision**: Keep Node, SQLite and the existing sender. Use a separate Chrome discovery extension and loopback controller. The pilot isolates all data, paid calls and outbound jobs. Live mode requires a verified import, preserves operator state and backs up encrypted snapshots through Google Drive for desktop.
**Alternatives Considered**: Two live pollers compete for Telegram updates. A sync folder is unsuitable for the working database. An API switch is deferred.
**Consequences**: Availability depends on Windows sign-in and Chrome. Unknown send outcomes need review. Verify search capacity and Drive sync before migration.

## Decision: Separate hidden needs from buyer alerts
**Date**: 2026-12-14
**Status**: Accepted
**Context**: A request may describe a business problem without asking for a developer.
**Decision**: Let concrete problems through the local filter and use one three-way Haiku call in office mode. Store quiet prospects until promotion. Retain the paid project shortcut and human approval. Save intermediate state and serialize paid calls.
**Alternatives Considered**: Keyword rules alone miss context. Full scoring on all posts increases costs.
**Consequences**: Compare approvals per 100 completed searches and paid cost per approval. Old model logs retain their original format.

## Decision: Pitch by business problem, not by tech stack
**Date**: 2026-12-09
**Status**: Accepted
**Context**: The bot has to decide which posts to answer and how to pitch Acceleret.
**Decision**: In the user's words, Acceleret solves business problems through code and is not limited to any stack. Drafts lead with the poster's problem and how we'd solve it. A post is never skipped just because it names a technology we haven't used.
**Alternatives Considered**: Matching by tech stack. The user rejected this.
**Consequences**: The scorer judges "is this a real paid need we can solve", not stack fit. Past work (`portfolio.md`) is optional proof, not the main pitch.

## Decision: Target clients outside India
**Date**: 2026-12-09
**Status**: Accepted
**Context**: The user wants international work paid in stronger currencies.
**Decision**: The scorer estimates the poster's country from profile location plus clues in the post (currency, time zone, company). Posts from India, or with no sign of a foreign client, are dropped.
**Alternatives Considered**: Relying on the scraper's country filter. Rejected because it's unclear whether that filters on the post or the author (see `research.md`).
**Consequences**: Some foreign posts with no location clues will be missed. We accept that to keep the queue relevant.

## Decision: Custom TypeScript app, not n8n
**Date**: 2026-12-09
**Status**: Accepted
**Context**: The user asked which option is cheaper, then told me to decide. Running cost is the same for both when self-hosted (see `research.md`).
**Decision**: A small Node 24 + TypeScript service that runs on the existing VPS.
**Alternatives Considered**: n8n self-hosted (same cost, but heavier on the server, and the country filter, duplicate tracking and Telegram approve buttons are harder to test there). n8n Cloud (paid plan of about €20–24/month, and checking each post separately would exceed its run limit).
**Consequences**: Everything lives in code with unit tests. There's no visual workflow editor.

## Decision: A human approves every message; nothing is posted automatically
**Date**: 2026-12-09
**Status**: Accepted
**Context**: LinkedIn's User Agreement bans bots that comment, message or add contacts, and the penalty is account restriction. Unipile-style senders count as bots.
**Decision**: The bot only finds, scores and drafts. Drafts go to the user on Telegram; the user opens the post and sends from their own account.
**Alternatives Considered**: Automatic sending through Unipile. Rejected because the main LinkedIn account is worth more than the time saved.
**Consequences**: About 10 seconds of the user's time per lead. The account isn't put at risk by automation.

## Decision: Claude Opus 5.5 for both scoring and drafting
**Date**: 2026-12-09
**Status**: Accepted
**Context**: The account has $200/month of Claude credit. Estimated spend at about 3,000 posts and 100 drafts a month is about $25–35 on Opus.
**Decision**: `claude-opus-5-5` with structured outputs (Zod). Scoring runs at effort `low`, drafting at `high`. The system prompt is cached.
**Alternatives Considered**: Haiku 5.5 for scoring. It's cheaper, but the credit covers Opus, and scoring decides which leads you ever see.
**Consequences**: If volume grows past ~15k posts a month, revisit with a cheaper first-pass filter.

## Decision: Apify for finding posts
**Date**: 2026-12-09
**Status**: Accepted (exact Apify scraper still to choose)
**Context**: LinkedIn's official API doesn't search other people's posts.
**Decision**: An Apify post-search scraper that works without logging in, called through Apify's API. Our LinkedIn account is never touched.
**Consequences**: Depends on a third-party scraper that may break or change price. The source code sits behind one function, so it can be swapped.

## Decision: Vitest for tests
**Date**: 2026-12-09
**Status**: Accepted
**Decision**: Vitest is the standard choice for TypeScript. Claude and Apify calls are faked in unit tests, so tests use no network and cost nothing.

## Decision: Learn from the replies people send back, not just from approvals
**Date**: 2026-12-09
**Status**: Accepted (design; not built yet)
**Context**: The user wants a rating engine. A message is only worth something if the person writes back in a good way. Replies that are rude, irrelevant, or that call the message AI or a bot count against it, and being taken for AI or a bot counts very heavily.
**Decision**:
- Every sent message is tracked against what happened next. Outcome scores (starting values, to be tuned):
  - meeting or call booked: +5
  - positive or interested reply: +3
  - polite "not now": 0 (the user's call: courteous, but not a win)
  - no reply after 7 days: −2 (the user's call: silence is a failure, but not as bad as a negative reply)
  - negative reply: −3
  - reply calling it AI, a bot, spam or a template: −8, the heaviest penalty.
- How outcomes are captured without touching the LinkedIn account:
  - **Comment replies:** re-scrape the post's comments through Apify a few days later.
  - **DMs:** the user pastes or forwards the reply to the Telegram bot, or taps a quick outcome button. Claude classifies the reply text.
  - **No reply:** if nothing is logged within 7 days, it's marked automatically.
- Before a draft reaches the user, Claude checks it for "sounds like AI" and rewrites it if needed, so we prevent the heaviest penalty instead of only scoring it afterwards.
- Learning: the drafter gets the best- and worst-scoring past messages as examples. Periodically, Claude compares winners with losers and proposes changes to the style guide, which the user approves. The bot also deliberately varies style a little, so it keeps discovering what works instead of repeating one formula.
**Alternatives Considered**:
- Learning from approvals only: it measures what the user likes, not what prospects answer.
- Reading the LinkedIn inbox automatically: that's automation on the account, which breaks LinkedIn's terms.
- Fine-tuning a model: not needed at this volume. Examples and a style guide in the prompt are enough.
**Consequences**: Reply rates are low and noisy, so patterns need roughly 50–100 sent messages to be trustworthy. No setup can guarantee a reply; this one raises the odds and measures them. The success metric is the positive-reply rate per message sent.

## Decision: Host on GCP for now, move later
**Date**: 2026-12-09
**Status**: Accepted (temporary)
**Context**: The user has GCP free credit for about the next 18 days (until roughly 2026-12-27) and will move hosting after that.
**Decision**: Run the bot on a small GCP Compute Engine VM. Package it as a Docker container with the SQLite file on the VM's disk.
- The Telegram bot polls Telegram for updates, so it needs no domain, HTTPS or open ports.
- Moving later means copying one SQLite file and running the same container somewhere else.
**Alternatives Considered**: The existing Hostinger or DigitalOcean VPS. The user chose GCP while the credit lasts.
**Consequences**: Nothing in the code may depend on GCP-specific services, so the move stays a copy-and-restart. Before the credit runs out, either migrate or check whether GCP's always-free small VM tier covers this bot (not verified for 2026). Set a GCP budget alert so nothing is billed once the credit ends.

## Decision: Keep every Claude call as a dataset
**Date**: 2026-12-09
**Status**: Accepted
**Context**: The user wants to keep all scoring data so the project can later move to a cheaper model without guessing. The user left the method to me.
**Decision**: Log every call in full (system prompt by version, input, structured output, model, effort, tokens, cost) in SQLite, keyed by post id so it can be joined later to the user's decisions and to reply outcomes. Export it to JSONL. Evaluating a cheaper model against this data is the primary use; fine-tuning stays optional.
**Alternatives Considered**: Logging only outputs. Rejected: without the exact prompt and input, a cheaper model can't be compared fairly. Sending logs to a third-party observability tool. Rejected: another account and service for no gain at this scale.
**Consequences**: The database grows by a few KB per call, which is fine for years at this volume. It now holds irreplaceable data, so backups matter (see `dataset.md`).

## Decision: harvestapi search, then a free filter and a Haiku gate before Opus
**Date**: 2026-12-09
**Status**: Accepted (the user said "Yes, go ahead")
**Context**: Live tests showed monkey.d.scraping saw about 21 posts a week, far too few. harvestapi sees LinkedIn's full search (60 posts an hour) but mostly noise. Scoring everything with Opus would cost about $200+/month, over the $160 cap.
**Decision**: Switch the source to `harvestapi~linkedin-post-search` with LinkedIn Boolean queries (`NOT hiring`) and an exact `postedLimitDate`, so nothing is paid for twice. Then a free text filter, then a Haiku 5.5 yes/no gate (about $0.0001 a post), then Opus 5.5 only for "yes" posts. The user approved using Haiku for the gate and upgrading Apify to about $29/month.
**Alternatives Considered**: Keeping monkey.d.scraping (too little volume). Sending everything to Opus (over budget). Using only the free filter (too loose on its own; it can't judge intent).
**Consequences**: A second model is in the dataset (purpose `gate`), which can also be evaluated later. Apify needs the paid plan: the free $5 lasts about 5 days at hourly runs.

## Decision: Relevance-sorted 24-hour searches every 3 hours
**Date**: 2026-12-10
**Status**: Accepted (the user said "Yes, switch it")
**Context**: Newest-first searches every 30 minutes found no buyers. LinkedIn matches quoted phrases loosely, so the newest results are mostly noise. A measured test showed relevance sorting surfaces genuine buyer posts (see `search-cycle.md`, "Query test").
**Decision**: Sort by relevance, over the last 24 hours, every 3 hours, 20 posts per query, using the 5 best-performing query styles.
**Alternatives Considered**: Newest first with more posts per run (pays for more noise). Weekly windows (leads too stale to reply to). Google search of LinkedIn posts (returned no posts). The founder-author filter (skewed to Indian, equity-only posts).
**Consequences**: About the same Apify cost as before. Leads arrive up to 3 hours late, plus LinkedIn's own delay. Repeats in overlapping windows are paid for in Apify, not Claude.

## Decision: Send approved actions through a Chrome extension in the user's own browser
**Date**: 2026-12-10
**Status**: Accepted (the user asked for one-tap sending, then said "now build the chrome extension")
**Context**: The user wants LinkedIn actions done automatically after approval. LinkedIn's terms ban automation whatever the approval; the account risk is the user's to accept, and they accepted it.
**Decision**: A Manifest V3 extension in the user's logged-in Chrome. It polls a token-protected local API (127.0.0.1 only, web-page origins refused), opens each target in a background tab, posts the comment, then sends a connection request with no note, and verifies each result. Caps: 15 comments and 10 connection requests a day, at least 4 minutes apart. It starts in dry run. It pauses itself on checkpoint or limit pages.
**Alternatives Considered**:
- A headless browser, locally or on GCP: the easiest kind to detect, and a GCP login from a data-centre address looks suspicious.
- Unipile and similar services: EUR 49+ a month, server-side.
- Claude driving Chrome on request: needs a chat go-ahead for every send.
- Stealth or anti-detection techniques: refused by Claude, because their only purpose is deceiving LinkedIn's checks.
**Consequences**: Sending works only while the laptop is on with Chrome open. DMs stay manual until a later step automates them for accepted connections. Selectors are written against accessible labels and need maintenance when LinkedIn's layout changes.

## Decision: Run the bot on a GCP VM; sending runs in Chrome on the operator's PC
**Date**: 2026-12-10
**Status**: Accepted (the user: "nothing should depend on u or my pc"; chose the Acceleret GCP account and "Employee's computer" for sending)
**Context**: The bot ran inside a Claude session on the user's laptop and stopped whenever the session or the laptop stopped. The user is handing day-to-day operation to an employee.
**Decision**:
- A dedicated GCP project `acceleret-linkedin-bot` with an e2-small Debian VM in Mumbai and a static IP.
- systemd runs the bot (restart always); Caddy gives HTTPS via sslip.io (no domain needed).
- A daily disk snapshot is taken, kept 14 days.
- The Chrome extension on the employee's PC, logged into the user's LinkedIn, polls the server over HTTPS with the shared token.
**Alternatives Considered**:
- Chrome on the VM: always on, but LinkedIn sees the account used from a data centre, and nobody is there to answer verification prompts.
- Manual sending: no automation.
- Docker: unnecessary for one small Node process.
- Cloud Run: needs an always-on process plus a persistent SQLite disk, which suits a VM better.
**Consequences**:
- Sending only happens while the employee's Chrome is open (approved items queue meanwhile).
- The sender API is now reachable from the internet, guarded by the token, refusal of web-page origins, and HTTPS.
- Deploys go through `deploy/deploy.ps1`.
- The laptop must not run the bot any more.

## Decision: Separate search reports and manual prospects from lead alerts
**Date**: 2026-12-13
**Status**: Accepted
**Context**: The live bot processed 196 new posts and eight full scores in a 24-hour sample with no leads. Seven of nine historical approvals were first seen over two hours after posting. The owner wanted fewer interruptions and better coverage.
**Decision**: Keep the regular half-hour checks. Add a separately scheduled relevance search every six hours over the past day, capped at 20 rows per query. Show routine reports on demand and warn once per ongoing issue. Keep automatic thresholds unchanged. Offer recent borderline projects on demand via `/prospects`.
**Alternatives Considered**: Wider windows every half hour repeatedly fetch many of the same posts. Lower automatic thresholds would push weak or indirect requests into Telegram.
**Consequences**: The extra searches consume Apify credit. The stored post ID prevents repeat scoring. Manual prospects need human verification and have no send action. The existing monthly cap and approval flow stay in effect.

## Decision: Fully assess explicit freelance project budgets
**Date**: 2026-12-13
**Status**: Accepted
**Context**: A cookbook website and a fixed-price app were rejected by employment keywords. The quick check asks whether the author is the buyer, which can also lose a real paid project posted by an intermediary.
**Decision**: After free checks and normal budget controls, send software requests with concrete project and payment signals straight to full scoring. Show relayed paid projects at fit 5 in manual prospects. Unpriced third-party leads require 6 there. Automatic cards still require 8 for third parties.
**Alternatives Considered**: Full scoring for every post increases costs for unrelated posts. Sending all paid listings as lead cards risks contacting job boards and listing services.
**Consequences**: Some extra scores, with unknown client locations and intermediary risk visible for manual review. No automated contact through the shortlist.

## Decision: Use all 100 default queries per search
**Date**: 2026-12-13
**Status**: Accepted
**Context**: The owner requested 100 queries and prioritized coverage. The running actor's input schema accepts this list in a single request.
**Decision**: Preserve the existing eight and add 92 distinct project requests. Send all of them for every fresh, manual and discovery search using the existing array input and duplicate checks.
**Alternatives Considered**: Rotating subsets would leave some phrases outside a given fresh search window.
**Consequences**: Higher potential source usage and longer searches. Explicit operator overrides, interval, post limits, approval and scoring thresholds remain unchanged.
