# Known Issues

## ISSUE-010: Office search coverage needs a signed-in trial
**Status**: Open
**Severity**: High
**Discovered**: 2026-12-14
**Symptom**: The local dashboard may report fewer than 500 searches per half hour or incomplete results.
**Root Cause**: Only the first rendered page is read. Rendering time, language, missing post details and browser session state affect coverage.
**Workaround**: Compare pilot samples to the real browser. Keep holds in force until the cause is resolved.
**Fix**: Pending live validation.
**Regression Test**: src/extension/discovery.test.js and src/office/workflow.test.ts use simulated pages and clocks.

## ISSUE-011: Hiring hashtag on a buyer request
**Status**: Resolved
**Severity**: High
**Discovered**: 2026-12-14
**Resolved**: 2026-12-14
**Symptom**: A proposed hashtag exclusion lost one historical lead during replay.
**Root Cause**: Treating a hashtag alone as evidence of employment.
**Workaround**: Retain the full employment checks.
**Fix**: Preserve explicit buyer signals and apply the hashtag exclusion to weak signals only. Replay kept all seven previous leads.
**Regression Test**: src/leads/prefilter.test.ts

## ISSUE-001: A topic file named claude.md loads as CLAUDE.md on Windows
**Status**: Resolved
**Severity**: Low
**Discovered**: 2026-12-09
**Resolved**: 2026-12-09
**Symptom**: `knowledge-base/claude.md` was injected into the session as project instructions.
**Root Cause**: Windows filenames ignore case, so Claude Code picks up `claude.md` as a `CLAUDE.md` instructions file.
**Workaround**: Don't name any file `claude.md`.
**Fix**: Renamed it to `claude-api.md`.
**Regression Test**: none (naming convention, recorded here)

## ISSUE-002: Posted comment reported as UNCONFIRMED
**Status**: Resolved
**Severity**: Medium
**Discovered**: 2026-12-10
**Resolved**: 2026-12-10
**Symptom**: The Project Wire comment was posted, but the extension reported `UNCONFIRMED: clicked "Comment" but didn't see the comment appear`. Telegram told the user to check before posting by hand.
**Root Cause**: `commentVisible()` in `extension/actions.js` only matched elements with no child elements. LinkedIn rendered that comment as `p > span` with a nested element inside the text, so no such element contained it.
**Workaround**: For an UNCONFIRMED result, check the post before posting by hand.
**Fix**: Match `p`/`span` elements by their whole `textContent` (excluding the editor and anything containing it). The job was corrected to `sent` after checking the live post.
**Regression Test**: `src/extension/actions.test.js` › "confirms a comment LinkedIn renders with nested elements inside the text" (fails on the old code)

## ISSUE-003: Connection request failed with NO_SEND because of hidden video-player dialogs
**Status**: Resolved
**Severity**: High
**Discovered**: 2026-12-10
**Resolved**: 2026-12-10
**Symptom**: Telegram showed "Couldn't send the connection request to Sana Altaf: NO_SEND: the invitation dialog had no Send button". No invitation was sent: her profile still showed Connect, at 3rd degree.
**Root Cause**: `findDialog` took the first `[role="dialog"]` on the page. LinkedIn profiles already contain two hidden dialogs from the video player (`display: none`, `aria-hidden`), so the real invitation dialog was never used.
**Workaround**: None needed now. Before the fix: send the request by hand.
**Fix**: Only accept a shown dialog that appeared after the click, and wait up to 6 seconds for its buttons. `NO_SEND` now lists the buttons it saw. Sana's connection request (and the new DM) were re-queued.
**Regression Test**: `src/extension/actions.test.js` › "ignores LinkedIn's hidden video-player dialogs…" (fails on the old code); also "waits for the dialog's buttons when they render after the dialog".

## ISSUE-004: Connect under "More" not sent; could have matched a sidebar suggestion
**Status**: Resolved
**Severity**: High
**Discovered**: 2026-12-10
**Resolved**: 2026-12-10
**Symptom**: Sana Altaf's retried connection request reported `UNCONFIRMED: clicked Connect but the profile doesn't show Pending`. Her invitation was not on the sent-invitations page, so nothing was sent.
**Root Cause**: Three things, found by reading her live profile read-only:
1. Connect under More is an `<a role="menuitem" aria-label="Invite <name> to connect">` link.
2. No `role="dialog"` window was detected after the bare `.click()`. Possible reasons: the window is an `aria-modal`/`<dialog>` element, or the item needs a full pointer/mouse sequence. Not observed directly, because Claude clicking Connect for diagnosis was blocked.
3. On such profiles, Pending shows inside the More menu, not on the top card.

Also: after More opened, the fallback accepted *any* newly rendered "Connect" button. Sidebar suggestions ("Invite <someone else> to connect") load late, so it could have picked another person. That never happened (nothing was sent that day).
**Workaround**: Send by hand.
**Fix**:
- The fallback only accepts this person's exact invite label, or a "Connect" item inside an open `[role="menu"]`, never inside `aside`.
- Activation is a full press (pointer/mouse down/up, then click).
- Window detection includes `dialog[open]` and `[aria-modal="true"]`, and the Send button is looked for anywhere new.
- Success is confirmed by top-card Pending, an "invitation … sent" notice, or Pending/Withdraw inside More.
- If no window opens and nothing is pending: `NO_DIALOG … Nothing was sent.`

Sending was paused and Sana's request re-queued (jobs 9/10) until the user reloads the extension.
**Regression Test**: `src/extension/actions.test.js` › "connect on a profile like Sana Altaf's" (3 tests; all fail on the previous version)

## ISSUE-005: Bot replies lost on a flaky connection; network calls had no time limit
**Status**: Resolved
**Severity**: Medium
**Discovered**: 2026-12-10
**Resolved**: 2026-12-10
**Symptom**: `/search` at 17:11 IST got no reply. At 17:18 the bot answered "A search is already running", which was correct: a scheduled search had started at 17:16.
**Root Cause**: The reply's `sendMessage` failed with `ECONNRESET` on the user's connection and was never retried. Separately, no `fetch` to Apify or Telegram had a timeout, so a stalled connection could have hung a search forever and blocked all later ones. That was suspected but not what happened here: the background log lagged, which looked like a hang.
**Workaround**: Send the command again.
**Fix**: `src/net.ts` (`withRetry`, `isNetworkError`).
- Apify: every request has a 60s limit (90s for `waitForFinish` polls); GETs retry connection errors 3 times; the POST that starts a run is never retried, so it can't start twice; at most 15 minutes of waiting per run.
- Telegram: every call has a 30s limit (long polls: poll time plus 15s); messages and edits retry connection errors twice; `getUpdates` is left to the polling loop.

The restart cut a running search short: up to 13 posts were marked seen without full checking.
**Regression Test**: `src/net.test.ts`, `src/telegram/api.test.ts`, `src/leads/apify.test.ts` › "ApifyClient resilience"

## ISSUE-006: Routine searches flooded Telegram
**Status**: Resolved
**Severity**: Medium
**Discovered**: 2026-12-13
**Resolved**: 2026-12-13
**Symptom**: An empty search produced a Telegram message every half hour.
**Root Cause**: The same unconditional summary notification ran for scheduled and manual cycles.
**Workaround**: Use `/status` to see the latest report.
**Fix**: Separate triggers, persist reports, suppress repeated warnings and keep automatic lead delivery.
**Regression Test**: `src/telegram/search.test.ts`, `src/scheduler.test.ts`, `src/telegram/bot.test.ts`.

## ISSUE-007: Freelance projects dropped as employment ads
**Status**: Resolved
**Severity**: High
**Discovered**: 2026-12-13
**Resolved**: 2026-12-13
**Symptom**: A paid WordPress build and a fixed-price mobile app were marked seen before any model checked them.
**Root Cause**: The free filter matched "years of experience" and the phrase "full-time position" even after explicit negation. It also dropped short requests and treated "actively looking" as job hunting.
**Workaround**: A previously seen post will not be reprocessed just because the filter changes. The two identified posts were scored once through the normal capped scorer, preserving their existing records.
**Fix**: Narrowed the employment and brevity checks. Projects with explicit payment terms can go straight to full scoring. Both recovered posts were classified as third-party requirements with fit 5 and unknown location.
**Regression Test**: `src/leads/prefilter.test.ts`, `src/pipeline.test.ts`, `src/leads/store.test.ts`.

## ISSUE-008: Empty failed searches looked successful
**Status**: Resolved
**Severity**: Medium
**Discovered**: 2026-12-13
**Resolved**: 2026-12-13
**Symptom**: A failed Apify run with zero rows could appear as a successful empty search.
**Root Cause**: The client returned the dataset regardless of final run status.
**Workaround**: Inspect the actor run status for past searches.
**Fix**: Raise a search error when a non-success run has no items. Keep usable partial results.
**Regression Test**: `src/leads/apify.test.ts` and `src/telegram/search.test.ts`.

## ISSUE-009: Automatic DMs lost when Chrome had no open window
**Status**: Resolved
**Severity**: High
**Discovered**: 2026-12-14
**Resolved**: 2026-12-14
**Symptom**: Every automatic DM that came due failed with "Extension error: No current window" and was never sent. This hit jobs 10, 13 and 16 (Sana Altaf, Ellie Rojas, Ari Bhakti Subagja) on 2026-12-11.
**Root Cause**: Chrome keeps running in the background with every window closed. In that state `chrome.tabs.create` throws "No current window", and the runner reported the throw as a hard failure. A DM is due hours after approval, so it usually ran while no window was open.
**Workaround**: None needed after the fix. Before it, keep a Chrome window open.
**Fix**: `extension/runner.js` (manifest 0.2.1).
- If `tabs.create` fails with "No current window", the runner opens its own minimised window and closes it afterwards.
- A DM that fails before anything is typed is reported as `waiting`, so the bot rechecks it later instead of failing it. Sign-in or verification pages still fail and pause sending.
- The three lost DMs were re-queued on the server; the database was backed up first, to `app.db.before-dm-requeue-20261214T051250`.

**Regression Test**: `src/extension/runner.test.js` covers three cases:
- "opens its own minimised window when Chrome has no window open…";
- "retries a DM later instead of losing it…";
- "still fails a DM when sending itself goes wrong or LinkedIn asks to sign in".

