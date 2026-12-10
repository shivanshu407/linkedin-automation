# LinkedIn Automation (Acceleret Outreach)
> Finds LinkedIn posts where clients outside India need software built, scores them with Claude, and drafts replies that a human approves and sends.

**Status:** built: Claude scoring, drafting and revising; the $160/month spend cap; the dataset log; the Telegram review bot; automatic Apify search every hour; drafts in the sender's own voice (`/profile`) (`npm run bot` runs everything). Not built yet: reply-based rating engine, night mode, deployment to GCP.

## Tech Stack
| Layer        | Technology |
|--------------|------------|
| Language     | TypeScript on Node 24 (ESM) |
| AI           | Claude API: `claude-opus-5-5` via `@anthropic-ai/sdk`, Zod structured outputs |
| Database     | SQLite through the built-in `node:sqlite` |
| Post source  | Apify `monkey.d.scraping/linkedin-post-search-scraper` (free plan, $5/month credit) |
| Approval     | Telegram bot @Linkedinkabot (Bot API over fetch, polls for updates) |
| Hosting      | GCP Compute Engine, temporary (planned), then move |
| Test Runner  | Vitest 5 (jsdom for the Chrome extension's page script) |

## Directory Structure
```
src/claude/      Claude calls: structured-call (cap + parse), scorer, drafter, pricing, spend-cap
src/leads/       LinkedIn post type, prompt rendering, LeadStore (posts, leads, drafts, events)
src/sender/      reads the sending person's LinkedIn profile and posts, and stores their voice
src/telegram/    Telegram bot: API client, lead cards, button and edit handling, polling runner
src/app.ts       wires the database, spend cap, call log and Claude client
src/pipeline.ts  one search cycle: Apify → dedupe → score → draft → lead card
src/scheduler.ts runs the cycle every N hours, remembered across restarts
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
| Run the bot  | `npm run bot` (only one copy at a time) |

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
| telegram.md       | Before touching the bot, cards or lead review |
| search-cycle.md   | Before touching search, keywords, markets or scheduling |
| sender-voice.md   | Before touching the drafting voice or /profile |
| chrome-sender.md  | Before touching sending, the Chrome extension or LinkedIn page selectors |
| research.md       | Before choosing tools or how messages get sent |
| portfolio.md      | Optional: past work, if a reply needs proof |
| changelog.md      | When tracing history |
