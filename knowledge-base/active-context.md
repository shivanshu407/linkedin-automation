## Current Status
**Last Updated**: 2026-12-09
**Last Agent Session**: Decided the design (see `decisions.md`). Built the TypeScript scaffold and the Claude core: scorer, drafter and a $160/month spend cap.
**Test Suite Status**: pass. `npm test`: 29/29 across 6 files; `npm run typecheck`: clean.

## In Progress
- [ ] Apify post source: pick a scraper, write `src/leads/apify.ts`, and add duplicate tracking (a `posts` table)
- [ ] Telegram approval bot: send each draft with the post link, plus Approve/Skip buttons
- [ ] Scheduler (every few hours) and a pipeline entry point
- [ ] Deploy to the VPS

## Blocked On
- Accounts only the user can create: an **Apify** account (for its API token) and a **Telegram bot** (from @BotFather, for the token and the user's chat id). The Claude key goes into `.env`.

## Decisions Needed
- Search keywords and target countries: defaults are drafted in `research.md`; confirm or adjust.
- Which past clients drafts may name (`portfolio.md`). Until then, drafts name none.

## Next Steps (for the next agent session)
1. Once a key is in `.env`, run a live smoke test of `scorePost` on 5–10 real posts and review the quality of scores and drafts.
2. Build the Apify source and the `posts` table.
3. Build the Telegram approval flow.

## Do Not Touch
- `src/claude/spend-cap.ts` cap semantics: the user set the $160 limit.
