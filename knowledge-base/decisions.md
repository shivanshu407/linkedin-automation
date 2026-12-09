# Decisions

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
