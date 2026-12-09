## Current Status
**Last Updated**: 2026-12-09
**Last Agent Session**: Built the Telegram review bot (approve, don't respond, edit with Claude rewrite), the lead storage and the dataset log. Sent a live demo lead (#1, Comp2U) to the owner's Telegram with the bot running locally.
**Test Suite Status**: pass. `npm test`: 59/59 across 10 files; `npm run typecheck`: clean.

## In Progress
- [ ] Apify post source: `src/leads/apify.ts` with monkey.d.scraping, then a pipeline (search → `store.savePost` → score → draft → `bot.sendLead`). The `posts` table and duplicate check already exist.
- [x] Telegram bot: lead cards with Approve / Don't respond / Edit and the Claude rewrite loop (see `telegram.md`)
- [ ] Reply-based rating engine (see `decisions.md`): log outcomes, check drafts for AI-sounding text, and feed the best and worst past messages back into the drafter
- [ ] Live test findings (2026-12-09): monkey.d.scraping was chosen over harvestapi (more relevant, 4× cheaper). Neither returns the author's location, so many posts land as "country unknown" and get dropped. Fix the search phrases and the country handling.
- [ ] Scheduler (every few hours) and a pipeline entry point
- [ ] Nightly database backup sent to the user's Telegram (the dataset lives in the SQLite file)
- [ ] Join the user's decisions and reply outcomes to `claude_calls` on `subject_id` once those tables exist
- [ ] Deploy to GCP (Docker on a small VM) before ~2026-12-27, then move hosts (see decisions.md)

## Blocked On
- Nothing. All keys are in `.env` (Claude, Apify, Telegram bot @Linkedinkabot, chat id) as of 2026-12-09.

## Decisions Needed
- Search keywords and target countries: defaults are drafted in `research.md`; confirm or adjust.
- Which past clients drafts may name (`portfolio.md`). Until then, drafts name none.

## Next Steps (for the next agent session)
1. Once a key is in `.env`, run a live smoke test of `scorePost` on 5–10 real posts and review the quality of scores and drafts.
2. Build the Apify source and the `posts` table.
3. Build the Telegram approval flow.

## Do Not Touch
- `src/claude/spend-cap.ts` cap semantics: the user set the $160 limit.
