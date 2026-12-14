## Current Status
**Last Updated**: 2026-12-14
**Last Agent Session**: Implemented and packaged the office PC pilot and live controller. Local pilot dashboard verified stopped at http://127.0.0.1:47616/ with zero attempts, no sender and no Telegram poller. Production GCP, credentials, live data and messaging remain unchanged. See office-controller.md.
**Test Suite Status**: Baseline 238 tests. Final 316/316 tests and typecheck passed. Windows package smoke tested with isolated data and mocked Telegram.

## In Progress
- [ ] Pair Acceleret Discovery on the dedicated PC, verify rendered posts, throughput, Start/Stop and logon recovery. Confirm Drive sync and sender 0.3.0 dry run during the handoff. Keep one poller.
- [ ] **Reload the Chrome extension (0.2.1)** on the user's laptop and on the employee's PC (new `dist/Acceleret-LinkedIn-Sender.zip`). This is the DM fix, ISSUE-009. DM jobs 10, 13 and 16 are re-queued, due from 2026-12-14 05:42 UTC.
- [ ] **Apify credit**: $9.51 of $10 used on 2026-12-14 (the cycle resets 2027-01-08). Searches stop at $9.75 until the user raises the plan or limit; at 100 queries, spend is about $5–6 a day.
- [x] Base 50d4267 includes the GCP move, expanded search and DM fix. The Windows build is a separate change.
- [x] Telegram bot: lead cards with Approve / Don't respond / Edit and the Claude rewrite loop (see `telegram.md`)
- [x] Scheduled searches, manual `/search`, quiet reporting and manual prospects (see `search-cycle.md` and `telegram.md`)
- [x] `/profile` voice learning (see `sender-voice.md`). Next: the user runs `/profile` on the sending account after the switch on 2026-12-10
- [x] harvestapi + free filter + Haiku gate + Opus (2026-12-09; see `search-cycle.md`)
- [x] Bot started 2026-12-10, free Apify plan (0.93 of 5 USD used by 08:40 UTC; about 1.60 USD a day at most).
- [x] Loosened `qualifies()` (2026-12-10): rejects only India; unknown location passes; fit 6 or more, or fit 8 or more for poster type "other". Watch whether unknown-location leads turn out to be Indian too often.
- [x] Chrome sender extension built and wired in (2026-12-10; see `chrome-sender.md`). The bot runs with the sender API on.
- [ ] **The user installs the extension** (Load unpacked `extension/`), then does a dry run on the next approved lead. After that: dry run off and `/resume`. Watch the first real sends.
- [x] Automatic DM after acceptance (2026-12-10; see `chrome-sender.md`).
- [ ] Later: read replies from the LinkedIn inbox for the rating engine (same extension).
- [x] Moved to GCP (2026-12-10). Handover to an employee on 2026-12-11; see `docs/operator-guide.md`.
- [ ] Employee setup: Telegram group (set `TELEGRAM_CHAT_ID` to the group id on the server and restart), and the extension from `dist/Acceleret-LinkedIn-Sender.zip` in the Chrome that is logged into the user's LinkedIn.
- [ ] Reply-based rating engine (see `decisions.md`): log outcomes, check drafts for AI-sounding text, and feed the best and worst past messages back into the drafter
- [ ] Nightly database backup sent to the user's Telegram (the dataset lives in the SQLite file)
- [ ] Join reply outcomes to `claude_calls` on `subject_id` once that table exists (decisions are already in `lead_events`)
- [ ] GCP credits: check billing before they run out (around 2026-12-27?) and decide whether to keep paying or move hosts.

## Blocked On
- The workspace is on the laptop. The signed-in office PC, Drive folder, backup key and reconciled production snapshot are required for live handoff.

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
1. Compare unique posts, fully scored requirements and approved leads over several days. Check GCP logs or `/status`. Do not start another poller locally.
2. The rating engine: an outcome table, a Telegram "they replied" flow, and the AI-tone check before drafts are sent.
3. Verify end-to-end Telegram command delivery during normal operator use.

## Do Not Touch
- `src/claude/spend-cap.ts` cap semantics: the user set the $160 limit. Pacing lives separately in `src/claude/pacing.ts`.
