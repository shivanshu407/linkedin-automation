# LinkedIn Automation (Acceleret Outreach)
> Finds LinkedIn posts where clients outside India need software built, scores them with Claude, and drafts replies that a human approves and sends.

The GCP bot checks new posts every 30 minutes and the past day every six hours. It sends Telegram lead cards for review and warnings for search problems. Use `/status` for the latest report or `/search` for a manual run. See `search-cycle.md` and `telegram.md`.

## Tech Stack
| Layer        | Technology |
|--------------|------------|
| Language     | TypeScript on Node 24 (ESM) |
| AI           | Claude API: `claude-opus-5-5` via `@anthropic-ai/sdk`, Zod structured outputs |
| Database     | SQLite through the built-in `node:sqlite` |
| Post source  | GCP uses Apify. The Windows pilot uses the local signed-in discovery extension. |
| Approval     | Telegram bot @Linkedinkabot (Bot API over fetch, polls for updates) |
| Hosting      | GCP Compute Engine VM `linkedin-bot` (project `acceleret-linkedin-bot`, Mumbai), systemd + Caddy HTTPS; sending via the Chrome extension on the operator's PC (see `deployment.md`) |
| Test Runner  | Vitest 5 (jsdom for the Chrome extension's page script) |

## Directory Structure
```
src/claude/      Claude calls: structured-call (cap + parse), scorer, drafter, pricing, spend-cap
src/leads/       LinkedIn post type, prompt rendering, LeadStore (posts, leads, drafts, events)
src/sender/      reads the sending person's LinkedIn profile and posts, and stores their voice
src/telegram/    Telegram bot: API client, lead cards, button and edit handling, polling runner
src/app.ts       wires the database, spend cap, call log and Claude client
src/pipeline.ts  one search cycle: Apify → dedupe → score → draft → lead card
src/scheduler.ts schedules fresh and 24-hour searches independently across restarts
src/dataset/     export of every Claude call to JSONL (future model switch)
src/db.ts        SQLite setup and the spend store
src/test-helpers.ts  fakes shared by tests
knowledge-base/  project docs: start here
```

## Critical Rules
- **Production runs on GCP** (`deployment.md`). Deploy with `powershell -File deploy\deploy.ps1`. Never run `npm run bot` locally at the same time: two Telegram pollers conflict.
- The day-to-day operator's guide is `docs/operator-guide.md`.
- Secrets live only in `.env`, which is gitignored; `.env.example` shows the keys.
- Claude spend is capped at **$160/month** (`CLAUDE_MONTHLY_CAP_USD`). Every Claude call must go through `structuredCall`.
- The sender requires approval before queuing outreach. The Windows pilot cannot send. See [operator setup](../docs/office-pc.md).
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
| office-controller.md | Before running the Windows controller, dashboard or import |
| office-queries.md | Before changing the 500 office queries or filtering |
| office-backup.md | Before configuring encrypted Drive backups or recovery |
| claude-api.md     | Before touching prompts, models or the spend cap |
| dataset.md        | Before touching logging, the database or prompts |
| telegram.md       | Before touching the bot, cards or lead review |
| search-cycle.md   | Before touching search, keywords, markets or scheduling |
| sender-voice.md   | Before touching the drafting voice or /profile |
| chrome-sender.md  | Before touching sending, the Chrome extension or LinkedIn page selectors |
| deployment.md     | Before deploying, touching the server, or changing hosting |
| research.md       | Before choosing tools or how messages get sent |
| portfolio.md      | Optional: past work, if a reply needs proof |
| changelog.md      | When tracing history |
