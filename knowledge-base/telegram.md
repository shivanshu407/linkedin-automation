# Telegram bot: lead review

## What it does
Each qualifying lead arrives in the owner's Telegram (bot @Linkedinkabot) as a card showing:
- country flag, fit score and category;
- the author;
- the post (first 600 characters);
- Claude's reason;
- the drafted comment and DM;
- a link to the post.

Three buttons:
- **✅ Approve**: the card is closed, then the bot sends the comment and the DM as two separate plain messages, so each can be copied with one press, plus an "Open post" button. The user posts both on LinkedIn themselves (see `decisions.md`).
- **🚫 Don't respond**: the lead is closed.
- **✏️ Edit**: the bot asks what to change. The user's next text message goes to Claude (`reviseDraft`, purpose `revise`). The new version is saved, the old card is marked "Revised", and a fresh card with buttons arrives. This can repeat as many times as needed.

Use `/start` or `/help` for the commands and `/cancel` to stop an edit. When the Chrome sender is enabled, approval queues actions as described in `chrome-sender.md`.

## Search notifications
- Scheduled searches (fresh and 24-hour) send qualifying cards immediately. The counts go to the server log and SQLite. No routine completion message follows a card or an empty search.
- `/status` reports the past 24 hours of distinct saved posts and created leads, including previously reviewed leads, plus the latest search outcome in IST. It works during an edit or an active search without calling Apify or Claude. A created lead can count even if card delivery failed.
- `/search` requests a fresh search and its summary, including zero matches. An active search blocks another one.
- `/prospects` quietly lists possible projects from the last 72 hours. Opening the list never calls Claude or queues outreach. The GCP runner keeps the read-only five-item view. The office runner includes controls described below.
- `src/telegram/search.ts` saves the latest report and warning category in `app_state` under `last_search_report` and `last_search_alert`. A search exception, stopped cycle or post failure prompts a warning once until the category changes or a healthy run clears it. Raw errors stay in service logs. A failed notification leaves the previous alert state in place.

## Office review and controls

The final `LeadBot` constructor argument connects Telegram to the office controller. The owner can review potential opportunities five at a time with `/prospects` and **Next**. The bot uses the saved post ID behind each button, so a new search cannot change the target of an older button.

1. Haiku opportunities display the post, source link and reason. A numeric rating appears only when an actual Opus score is available. Existing scored near-misses stay available. Automatically qualifying projects waiting for a draft stay out of this list.
2. **Dismiss** hides a prospect without deleting the post. **Promote to Lead** saves the owner's request, reuses completed model calls and requests the missing score or personalised draft using the existing capped Claude path. No LinkedIn jobs are created at this stage.
3. The owner can edit, skip or approve the usual lead card. Approval and all dependent queue entries share one SQLite transaction. A failed queue write leaves the lead pending.
4. Office `/pause` and `/resume` use the dashboard's saved state. While paused, the bot still answers status and list requests. It blocks promotion, paid edits, approval and manual searches until work resumes. The existing GCP runner retains its sending-only pause.

The `LeadStore` constructor adds the `opportunities` table to existing databases. Its numeric ID is used in callbacks. It stores the post ID, an optional Haiku reason, dismissal state and next retry time. Scored near-misses receive an ID when displayed. An interrupted promotion remains pending beyond the ordinary 72-hour window. The office runner calls `resumePromotion()` for one due request at a time. An exhausted monthly budget defers that request for an hour, other failures for five minutes. A manual retry can resume sooner. A Telegram delivery failure can be retried without redrafting. A lost delivery acknowledgment can still result in two visible cards pointing to the same lead.

## How it is structured
- `src/telegram/api.ts`: a minimal Bot API client over `fetch` (sendMessage, editMessageText, answerCallbackQuery, getUpdates). `TelegramPort` is the interface; tests use a fake.
- `src/telegram/card.ts`: card text (HTML), buttons, callback data (`a:<id>`, `s:<id>`, `e:<id>`), flags, HTML escaping.
- `src/telegram/bot.ts`: `LeadBot`, which handles each update.
- `src/telegram/run.ts`: polls Telegram for updates (`npm run bot`), so it needs no domain, HTTPS or open port.
- `src/leads/store.ts`: `LeadStore` over the tables below.
- `src/app.ts`: `createApp()` wires up the database, spend cap, call log and Claude client.

Tables (in `src/db.ts`):

| Table | What it holds |
|---|---|
| `posts` | Every post seen, so none is processed twice |
| `leads` | One row per lead. Status is `pending`, `editing`, `approved` or `skipped`, plus the card's Telegram message id |
| `drafts` | Every version of a lead's draft, with the user's edit instruction |
| `lead_events` | Every action in order: created, shown, approved, skipped, edit_requested, revised, revise_failed, edit_cancelled |

## Conventions and rules
- Only `TELEGRAM_CHAT_ID` (the owner) is served. Taps and messages from any other chat are ignored and change nothing.
- Only one lead waits for edit instructions at a time. Tapping Edit on another lead moves the focus to that one.
- A decided lead (approved or skipped) can't be changed by a second tap.
- If the Claude cap blocks a rewrite, or the rewrite fails, the bot says so, and the lead returns to `pending` with its current draft still usable.
- Post text is HTML-escaped on cards: it's untrusted.
- `drafts` and `lead_events` are part of the dataset (see `dataset.md`). Never delete from them.

## Known gotchas
- Updates are handled one at a time, in order. A Claude rewrite (a few seconds) delays the next tap until it's done.
- If the bot is offline, Telegram holds updates for 24 hours and they are processed on restart.
- Two copies of the bot polling the same token conflict. Run only one: locally **or** on the server.

## How it is tested
- `src/telegram/search.test.ts` covers quiet runs, cards, manual results, failure alerts, and persisted status. `src/telegram/bot.test.ts` covers owner and group command handling during edits. `src/leads/store.test.ts` checks the rolling totals. Run via `npm test -- src/telegram src/leads/store.test.ts`. See `search-cycle.md` for timing.
- `src/telegram/bot.test.ts` checks approval, editing, owner checks, office promotion, paging, retry, paused commands and rollback of failed queue writes against fake Telegram and Claude services. `src/leads/store.test.ts` covers persistent review IDs, dismissal, unsafe URLs and atomic lead creation.
- `src/telegram/card.test.ts`: card content, HTML escaping, truncation, version label, flags, callback round-trip.
- `src/leads/store.test.ts`: duplicate posts, lead creation, draft versions, the lead in edit.
- Manual live check, 2026-12-09: one real post (Comp2U) was drafted by Claude and sent to the owner's Telegram, with the bot running locally.

Related: `claude-api.md`, `dataset.md`, `decisions.md`.
