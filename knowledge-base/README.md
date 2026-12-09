# LinkedIn Automation (Acceleret Outreach)
> Finds LinkedIn posts where clients outside India need software built, scores them with Claude, and drafts replies that a human approves and sends.

**Status:** the Claude core is built (scoring, drafting, $160/month spend cap). Not built yet: Apify post source, Telegram approval, scheduler, deployment.

## Tech Stack
| Layer        | Technology |
|--------------|------------|
| Language     | TypeScript on Node 24 (ESM) |
| AI           | Claude API: `claude-opus-5-5` via `@anthropic-ai/sdk`, Zod structured outputs |
| Database     | SQLite through the built-in `node:sqlite` |
| Post source  | Apify LinkedIn post-search scraper (planned) |
| Approval     | Telegram bot (planned) |
| Hosting      | Existing VPS (planned) |
| Test Runner  | Vitest 5 |

## Directory Structure
```
src/claude/      Claude calls: structured-call (cap + parse), scorer, drafter, pricing, spend-cap
src/leads/       LinkedIn post type and prompt rendering
src/dataset/     export of every Claude call to JSONL (future model switch)
src/db.ts        SQLite setup and the spend store
src/test-helpers.ts  fakes shared by tests
knowledge-base/  project docs: start here
```

## Critical Rules
- Secrets live only in `.env`, which is gitignored; `.env.example` shows the keys.
- Claude spend is capped at **$160/month** (`CLAUDE_MONTHLY_CAP_USD`). Every Claude call must go through `structuredCall`.
- Nothing posts to LinkedIn automatically. A human sends every message (see `decisions.md`).
- Pitch by business problem, not tech stack. Never invent or name clients in drafts.
- Tests never hit the real Claude API.
- Every Claude call is kept in `claude_calls` as a dataset. Never delete from it (see `dataset.md`).

## Quick Facts
| Key          | Value |
|--------------|-------|
| Repo         | https://github.com/shivanshu407/linkedin-automation (private) |
| Default branch | `main` |
| Prod URL     | none yet |
| Test Command | `npm test` |

## Reading Order
| File              | When to Read |
|-------------------|--------------|
| README.md         | Always first |
| active-context.md | Every session |
| decisions.md      | Before touching architecture |
| known-issues.md   | Before debugging anything |
| testing.md        | Before writing or changing tests |
| claude-api.md     | Before touching prompts, models or the spend cap |
| dataset.md        | Before touching logging, the database or prompts |
| research.md       | Before choosing tools or how messages get sent |
| portfolio.md      | Optional: past work, if a reply needs proof |
| changelog.md      | When tracing history |
