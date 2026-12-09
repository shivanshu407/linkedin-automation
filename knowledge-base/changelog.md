# Changelog

## 2026-12-09 — Keep every Claude call as a dataset
**What**: Every Claude call's full input, output, prompt version, model and cost is stored. Added a JSONL export.
**Why**: The user wants all scoring data kept, so a cheaper model can be tested, and possibly trained, before a later switch.
**Impact**: `structuredCall`, `scorePost` and `draftReply` now take one `deps` object (`{ client, cap, log }`) instead of `(client, cap)`. New tables `prompts` and `claude_calls`; existing databases gain them automatically on start.
**Files Changed**: `src/claude/call-log.ts` (new), `src/claude/structured-call.ts`, `src/claude/scorer.ts`, `src/claude/drafter.ts`, `src/db.ts`, `src/dataset/export.ts` + `export-cli.ts` + `export.test.ts` (new), `src/test-helpers.ts`, tests for scorer/drafter/structured-call, `package.json` (`export:dataset`), `knowledge-base/{dataset,README,claude-api,testing,decisions,active-context}.md`
**Tests**: Added 7 tests (logging of success, refusal and cap-blocked calls; prompt versioning; storing each prompt once; filtering; JSONL export). `npm test` 36/36 pass; `tsc --noEmit` clean; `npm run export:dataset` runs against the real database.
**Commit**: not committed yet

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
