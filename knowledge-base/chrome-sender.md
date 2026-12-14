# Chrome sender: posting approved comments and connection requests

## What it does
When the user taps ✅ Approve in Telegram, the bot queues LinkedIn actions for that lead:
1. the **comment** on the post;
2. about 5 minutes later, a **connection request** with no note to the author. This only happens when the author is a person with a stored `linkedin.com/in/...` link; company pages get the comment only.

A Chrome extension in the user's own logged-in Chrome polls the bot once a minute. It performs one due action in a background tab, checks the action worked, and reports back. Telegram then says ✅ Done, or ⚠️ with the reason and the text to post by hand.

**The DM is automated (since 2026-12-10).** It is queued behind the connection request and first checked about 2 hours later, then every 3 hours. It is sent once they accept, and dropped with a Telegram note after 14 days. Acceptance is checked on the user's **connections page** (newest first, matched by profile link), not by visiting their profile, so they don't see repeated profile views. Only after acceptance does the extension open their profile (it must show "· 1st"), follow the Message link to `linkedin.com/messaging/compose/`, type, send, and check the message is in the conversation. A lead with no personal profile link gets no connection request or DM; Telegram still shows the DM text.

Nothing is sent without the user's Approve. There is no stealth or anti-detection layer: it is a real browser, the user's own login, low volume, spaced out, and every action approved. That was decided with the user on 2026-12-10.

## Office PC mode

Use the updated unpacked sender extension in `extension/` and verify its saved URL and token on the office PC. Keep dry run enabled during handover. The office controller calls `queue.enableOffice()` before operating the queue. The original GCP sender keeps its existing behaviour where the rules below differ.

- Office mode requires the updated sender on `GET /v1/jobs/next` (`x-office-sender: 1`). An older helper gets HTTP 426 before it can claim a job. A per-claim nonce binds authenticated `POST /v1/jobs/:id/permit` and `POST /v1/jobs/:id/result` to the same attempt. The worker keeps credentials outside page scripts. It answers only the active job tab’s top frame.
- Before submitting a comment, connection invitation or DM the script checks permission with the controller. A denial or unavailable controller blocks the click. A Stop cannot undo an already submitted action. Record confirmed successes even if Stop arrived meanwhile.
- A checkpoint or limit stops the controller. A pre-submission job returns to the queue with dependents intact. If submission is uncertain the job becomes `held`. Dry-run success also stops the controller for review.
- Jobs left claimed after restart or ten minutes without a result, and unconfirmed submissions, are held for review. They reserve capacity and block dependent actions. Check the original post, profile or conversation before using `resolveHold` to mark sent, retry a verified unsent action, or cancel its chain. Each decision records a `send_review` event. No automatic retries for uncertain results.
- SQLite table `office_send_pauses` records pause intervals. The DM expiry clock ignores paused time. Resume moves pending DM checks by the time they were frozen, even across a Windows restart.

Run `npm test -- src/sending/queue.test.ts src/sending/api.test.ts src/extension/runner.test.js src/extension/actions.test.js` for recovery, permission checks, held actions and simulated browser tests. Real LinkedIn timing and account behaviour need a separate supervised dry run. See [testing](testing.md) and [Telegram review](telegram.md).

## How it is structured
- **Bot side**
  - `src/sending/queue.ts` (`SendQueue`, table `send_jobs`):
    - daily caps per kind (in any rolling 24 hours: 15 comments, 10 connection requests);
    - only one action at a time, with no forced gap (`minGapMinutes: 0`, the user's choice on 2026-12-10, because volume is low; configurable);
    - the connection request waits for its comment and is cancelled if the comment fails;
    - stale claims (10 minutes) are retried once;
    - pause/resume (`app_state.sending_paused`), `requeue` (after a dry run), `cancelLead`.
  - `src/sending/api.ts` is the local HTTP API on `127.0.0.1:47615`:
    - it needs `Authorization: Bearer <SENDER_API_TOKEN>` and refuses requests with a web-page `Origin`;
    - `GET /v1/health`, `GET /v1/jobs/next` (204 plus `x-blocked-reason` when nothing is due), `POST /v1/jobs/:id/result`;
    - a dry-run result requeues the job and pauses sending;
    - a failed Telegram notification still answers 200, so the extension never repeats an action.
  - `src/telegram/bot.ts`:
    - Approve calls `queueLead` when a queue is configured;
    - `/pause`, `/resume` and `/queue`;
    - `sendResult()` posts results to Telegram, and pauses all sending on `CHECKPOINT` or `LIMIT` errors.
  - `src/telegram/run.ts` starts the API only when `SENDER_API_TOKEN` is set. Without it, Approve still sends copy-paste text, as before.
  - `src/sending/setup-cli.ts` (`npm run sender:setup`) creates the token in `.env` and writes `extension/config.local.json` (gitignored).
- **Extension** (`extension/`, Manifest V3, plain JavaScript, no build step):
  - `manifest.json`: permissions `alarms`, `storage`, `scripting`, `tabs`; host access to `www.linkedin.com` and `127.0.0.1:47615`.
  - `background.js`: a one-minute alarm calls `runner.tick()`; the popup can ask for "Check now".
  - `runner.js`: each poll performs every due action back to back (at most 10; it stops after a failure so the bot can react). For each one it fetches the next job, opens the target in an **inactive tab**, injects `actions.js`, runs it, reports, and always closes the tab. Redirects to sign-in or checkpoint pages are reported as `CHECKPOINT` without touching the page.
  - `actions.js`: the page script, `globalThis.liActions.run(job, { dryRun })`.
  - `popup.html` / `popup.js`: sending on/off, dry run on/off, status and last result, and connection settings.

## LinkedIn page structure (read in the user's Chrome on 2026-12-10)
- Class names are scrambled (for example `mqxj6u`) and change often. **Never select by class.** Use accessible labels and visible text.
- **Comment box:** `[contenteditable="true"][aria-label="Text editor for creating comment"]`, a TipTap/ProseMirror editor. Text goes in with `execCommand("insertText")`, with a paste event as fallback.
- **Comment post button:** only appears after typing, so `findSubmit` takes the nearest enabled button reading Comment, Post, Reply or Submit that was not there before typing. The post's action-bar "Comment" button (labelled Comment, showing the comment count) and a "Report this ad" form's disabled Submit button must not be confused with it. Not yet seen live: the dry run confirms it.
- **Profile:** the name is the first `h1`/`h2` in `main`. Creators show **Follow** first and hide Connect under the top card's **More** button. The sidebar has other people's buttons labelled "Invite <name> to connect", so the script only clicks an invite labelled with **this** profile's exact name, or a "Connect" item that appeared after opening More.
- **Invitation dialog:** `[role="dialog"]` with "Send without a note". The script detects the weekly-limit text (`LIMIT`) and email-required dialogs (`NEEDS_EMAIL`). Success means the top card shows **Pending**.

## DM flow details
- **Queue:** `enqueueLead` adds `dm` with `after_job_id` set to the connect job, and `not_before` set to the connect delay plus `dmFirstCheckHours` (2).
- **Not accepted yet:** the extension reports `{ ok: false, waiting: true }` and the API calls `queue.defer()`. That requeues the job after `dmRecheckHours` (3) without using up an attempt and sends **no** Telegram message. After `dmMaxWaitDays` (14) it fails with `NOT_ACCEPTED`, and the bot says so.
- **Failures cascade:** if the connection request fails, the DM is cancelled too (`cancelDependents` is recursive).
- **Runner:** a DM job uses one tab and three pages:
  1. `CONNECTIONS_URL`, with `{kind: "connected", slug}`;
  2. their profile, with `{kind: "dm_prepare"}`, which returns `composeUrl`;
  3. `composeUrl` (must match `https://www.linkedin.com/messaging/compose/`), with `{kind: "dm", text}`.

  A "waiting" result doesn't stop the poll; other due actions still run.
- **Live structure (read on 2026-12-10, read-only):**
  - The connections page lists the 10 newest connections ("Connected on …"), with links `/in/<slug>/`.
  - A connected profile shows "· 1st" and a Message `<a href="/messaging/compose/?profileUrn=…&recipient=…">`.
  - The compose page has `div[contenteditable][role=textbox][aria-label="Write a message…"]` (class `msg-form__contenteditable`), plus a submit button "Send" in the same `<form>`, disabled until there is text.
- **Hidden dialogs (ISSUE-003):** LinkedIn pages carry hidden `role="dialog"` elements from the video player ("Modal Window", "Caption Settings Dialog"). The invitation-dialog lookup only accepts a shown dialog that appeared after clicking Connect, and waits for its buttons.

## Error codes from the page script
| Code | Meaning | Bot reaction |
|---|---|---|
| `CHECKPOINT` | sign-in or verification page | pauses all sending |
| `LIMIT` | weekly invitation limit | pauses all sending |
| `UNCONFIRMED` | clicked but couldn't see the result | says "check before doing it by hand"; no text resent |
| `NO_COMMENT_BOX`, `TYPE_FAILED`, `NO_SUBMIT` | comment couldn't be posted | sends the text to post by hand; cancels the connection request |
| `NO_CONNECT`, `NEEDS_EMAIL`, `NO_SEND` | connection request couldn't be sent | reports it with an "Open profile" button; the DM is cancelled too (`NO_SEND` lists the buttons it saw) |
| `NOT_CONNECTED` (with `waiting`) | DM recipient hasn't accepted yet | rescheduled quietly |
| `NOT_ACCEPTED` | no acceptance within 14 days | "⌛ … won't be sent" |
| `NO_MESSAGE_BOX`, `NO_SEND` (DM) | DM couldn't be sent | sends the DM text to send by hand |

## Conventions and rules
- The extension starts in **dry run**: it finds everything and clicks nothing. A successful dry run pauses sending; the user turns dry run off and sends `/resume`.
- Repeat safety: before typing, the script checks whether the same comment is already on the post.
- Keep volume low. Raise the caps in `DEFAULT_LIMITS` only on the user's decision.
- Never add stealth, fingerprint or anti-detection code.

## Known gotchas
- **Chrome with no window open**: `tabs.create` throws "No current window". The runner then opens a minimised window of its own and closes it afterwards (ISSUE-009).
- **DM failures before typing** (page didn't load, list unreadable, extension error) are reported as `waiting`, and the bot rechecks at the next acceptance check, up to `dmMaxWaitDays`. Failures once the compose page is reached, and CHECKPOINT, still fail.
- Chrome must be running on the sending PC (the bot itself runs on GCP; see `deployment.md`). Otherwise jobs wait in the queue.
- Leads created before 2026-12-10 from the query test have no `author_url`, so they get the comment only.
- If the extension's service worker restarts mid-job, the claim times out after 10 minutes and is retried once.
- LinkedIn layout changes produce clear failures (`NO_SUBMIT`, `NO_CONNECT`), never silent ones. Fix `actions.js` against the live page, and add a matching fixture test.

## How it is tested
- `src/sending/queue.test.ts`, `api.test.ts`, `setup-cli.test.ts`.
- `src/telegram/bot.test.ts`, "with the Chrome sender": Approve queues jobs, pause/resume/queue, results, CHECKPOINT pausing, UNCONFIRMED handling, dry run.
- `src/extension/actions.test.js` (jsdom): comment posting, dry run, UNCONFIRMED, no box, no double comment, CHECKPOINT; Connect under More, never the sidebar, dry run only looks, LIMIT, already pending.
- `src/extension/runner.test.js`: idle, a full job in an inactive tab with the tab closed, dry-run flag, CHECKPOINT redirect, off and offline, defaults from `config.local.json`.
- Not covered automatically: the real LinkedIn page. The first live run is a dry run with the user.

Related: `telegram.md`, `search-cycle.md`, `decisions.md`.
