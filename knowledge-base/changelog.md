# Changelog

## 2026-12-09 — Claude core: scorer, drafter, $160 monthly cap
**What**: TypeScript scaffold plus Claude scoring, drafting and a hard monthly spend cap
**Why**: The user decided on a custom app with Opus 5.5, covered by the $200/month credit, and asked for a $160 cap
**Impact**: First code in the repo. Every Claude call must go through `structuredCall`.
**Files Changed**: `package.json`, `package-lock.json`, `tsconfig.json`, `.env.example`, `.gitignore`, `src/claude/{pricing,spend-cap,structured-call,scorer,drafter}.ts` and their tests, `src/leads/post.ts`, `src/config.ts` (+ test), `src/db.ts`, `src/test-helpers.ts`, `knowledge-base/*`
**Tests**: Added 29 unit tests (config cap parsing, pricing, cap allowed/blocked/month rollover, refusal billing, fallback pricing, request shape, `qualifies` rules, prompt fencing). `npm test` 29/29 pass; `tsc --noEmit` clean. No live API call yet: no key is configured.
**Commit**: not committed yet

- Decisions recorded: custom app instead of n8n; human approval; Opus 5.5; Apify; clients outside India; Vitest
- Added `claude-api.md` and `testing.md` to the knowledge base

## 2026-12-09 — Project setup, portfolio and research
**What**: Linked the folder to GitHub; started the knowledge base; added a problem-first portfolio and LinkedIn automation research
**Why**: Groundwork before building the outreach bot
**Impact**: None (docs only)
**Files Changed**: `.gitignore`, `knowledge-base/{README,active-context,decisions,known-issues,changelog,portfolio,research}.md`
**Tests**: No automated test: docs only. Checked the GitHub connection with `git ls-remote origin`.
**Commit**: not committed yet
