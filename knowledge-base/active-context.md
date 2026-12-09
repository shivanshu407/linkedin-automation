## Current Status
**Last Updated**: 2026-12-09
**Last Agent Session**: Decided the design (see `decisions.md`). Built the TypeScript scaffold and the Claude core: scorer, drafter and a $160/month spend cap.
**Test Suite Status**: pass. `npm test`: 36/36 across 7 files; `npm run typecheck`: clean.

## In Progress
- [ ] Apify post source: pick a scraper, write `src/leads/apify.ts`, and add duplicate tracking (a `posts` table)
- [ ] Telegram bot: lead cards with ✅ Approve, 🚫 Don't respond and ✏️ Edit. On Edit, the user types the changes, Claude rewrites the draft and a new card arrives.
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
