## Current Status
**Last Updated**: 2026-12-10
**Last Agent Session**: Switched the search to harvestapi, with a free filter and a Haiku gate before Opus. Before that: the Telegram bot, the hourly cycle, `/profile` voice, Claude pacing. **The bot was STARTED on 2026-12-10** at the user's request, on the free Apify plan. Since 08:36 UTC it searches every 3 hours by relevance over the last 24 hours (see `search-cycle.md`, "Query test"). It runs on the user's laptop from this session, so it stops if the laptop or the session closes.
**Test Suite Status**: pass. `npm test`: 198/198 across 27 files; `npm run typecheck`: clean.

## In Progress
- [x] Telegram bot: lead cards with Approve / Don't respond / Edit and the Claude rewrite loop (see `telegram.md`)
- [x] Automatic search cycle, hourly, plus `/search` (see `search-cycle.md`)
- [x] `/profile` voice learning (see `sender-voice.md`). Next: the user runs `/profile` on the sending account after the switch on 2026-12-10
- [x] harvestapi + free filter + Haiku gate + Opus (2026-12-09; see `search-cycle.md`)
- [x] Bot started 2026-12-10, free Apify plan (0.93 of 5 USD used by 08:40 UTC; about 1.60 USD a day at most).
- [x] Loosened `qualifies()` (2026-12-10): rejects only India; unknown location passes; fit 6 or more, or fit 8 or more for poster type "other". Watch whether unknown-location leads turn out to be Indian too often.
- [x] Chrome sender extension built and wired in (2026-12-10; see `chrome-sender.md`). The bot runs with the sender API on.
- [ ] **The user installs the extension** (Load unpacked `extension/`), then does a dry run on the next approved lead. After that: dry run off and `/resume`. Watch the first real sends.
- [x] Automatic DM after acceptance (2026-12-10; see `chrome-sender.md`).
- [ ] Later: read replies from the LinkedIn inbox for the rating engine (same extension).
- [ ] Move the bot off the laptop (GCP) so it runs when the laptop is off.
- [ ] Reply-based rating engine (see `decisions.md`): log outcomes, check drafts for AI-sounding text, and feed the best and worst past messages back into the drafter
- [ ] Nightly database backup sent to the user's Telegram (the dataset lives in the SQLite file)
- [ ] Join reply outcomes to `claude_calls` on `subject_id` once that table exists (decisions are already in `lead_events`)
- [ ] Deploy to GCP (Docker on a small VM) before ~2026-12-27, then move hosts (see `decisions.md`)

## Blocked On
- Nothing technical. All keys are in `.env` (Claude, Apify, Telegram bot @Linkedinkabot, chat id).

## Decisions Needed
- **Automatic sending on LinkedIn:** the user wants the bot to do everything on LinkedIn itself. Options compared on 2026-12-09:
  - Unipile, €49/month, 7-day trial;
  - cheaper APIs (Swarmhit, UnAPI, LinkupAPI, Linked API);
  - outreach tools (HeyReach and similar);
  - self-built browser automation: rejected, highest ban risk, and we won't build detection evasion.

  Recommendation given: increase lead volume first, add a sender once there are about 10+ leads a day. It breaks LinkedIn's terms, so the account risk is the user's to accept. Not decided.
- **Apify upgrade:** the user will buy a plan once the free credit runs out (2026-12-10).
- **Which LinkedIn account sends (switching 2026-12-10):** the co-founder's or a sales team member's. Then run `/profile` on it.
- Past work in drafts: since 2026-12-10, drafts may cite work from the user's own LinkedIn posts (Kliently, The Travel Nexus, Da Wedding). Other clients from `portfolio.md` are still not named. Ask if the user wants to add more.

Dropped: **night mode** (auto-approve 00:00–10:00). Without an automatic sender, approving does nothing, so it had no effect. The user agreed on 2026-12-09.

## Next Steps (for the next agent session)
1. When the user says start: confirm the Apify plan, run `npm run bot`, and check the first cycles' Telegram funnel and the Apify/Claude spend.
2. The rating engine: an outcome table, a Telegram "they replied" flow, and the AI-tone check before drafts are sent.
3. Docker plus the GCP deployment.

## Do Not Touch
- `src/claude/spend-cap.ts` cap semantics: the user set the $160 limit. Pacing lives separately in `src/claude/pacing.ts`.
