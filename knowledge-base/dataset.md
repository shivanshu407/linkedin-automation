# Dataset: keeping every scoring and draft for a future cheaper model

Office records under purpose `gate` can have a decision of buyer, opportunity or irrelevant plus a reason. Older rows retain their boolean buyer field. Check the schema and prompt version before comparing them. Reviews resume from saved outputs by post ID and purpose. See [controller](office-controller.md).

## What it does
Every Claude call is stored in full: the exact system prompt, the exact input, the structured output, the model, the effort, tokens and cost. Over time this becomes a labelled dataset. Its main job is to let us test a cheaper model (for example Haiku 5.5) against Opus's past answers and the user's decisions, and switch only once it measures up. The user asked for this on 2026-12-09.

## How a model switch would work
1. **Evaluate (the main use).** Run the cheaper model on posts we've already scored. Compare its answers with Opus's scores, and with what the user actually approved or skipped. If it agrees on enough leads, switch. This needs no training at all.
2. **Few-shot.** Put a handful of the best past examples into the cheaper model's prompt.
3. **Fine-tune (only if needed).** The JSONL export is already in the system / input / output shape used for fine-tuning. Fine-tuning availability for Claude models depends on the platform. An open-source model could also be trained on it. Not planned now.

The labels that make the data valuable come from later features, joined on `subject_id` (the LinkedIn post id):
- the user's ✅ / 🚫 / ✏️ decision, including the edited text (Telegram bot, not built yet);
- the reply outcome score, from +5 down to −8 (rating engine, not built yet; see `decisions.md`).

## How it is structured
- `src/claude/call-log.ts`: `CallRecord`, the `CallLog` interface, and `promptVersion()`. The version is the first 12 characters of the SHA-256 of the exact system prompt text, so every output can be traced to the prompt that produced it.
- `src/db.ts`:
  - The `prompts` table stores each distinct system prompt once.
  - The `claude_calls` table has one row per call.
  - `SqliteCallLog` writes to both.
- `src/claude/structured-call.ts` logs after every call that reached Claude, including refusals and malformed output (`output_json` NULL). A call the spend cap blocks never reached Claude, so it isn't logged.
- `src/dataset/export.ts`: `readDataset()`, and `exportDataset()`, which writes `<purpose>.jsonl` files (`score.jsonl`, `draft.jsonl`, ...).
- `npm run export:dataset [dir]` writes to `data/dataset/` by default.

## Conventions and rules
- **Never delete from `claude_calls` or `prompts`.** This is the dataset. The spend cap uses its own `claude_spend` table.
- Changing a system prompt automatically creates a new `prompt_version`. Don't edit old rows to match a new prompt.
- Every Claude call must go through `structuredCall` with a `subjectId`, or it can't be joined to decisions and outcomes.
- The data includes public LinkedIn post text and author names. It's private working data: keep it in `data/` (gitignored), and never publish or share it.

## Known gotchas
- The SQLite file **is** the dataset. Losing the server disk loses it. Planned: a nightly backup of the database sent to the user's Telegram chat (with the Telegram bot), plus copying it whenever we change hosts (GCP now, moving later).
- The first 10 live test scorings on 2026-12-09 ran before logging existed, so they aren't in the dataset.

## How it is tested
- `src/claude/structured-call.test.ts`: success, refusal and cap-blocked calls are logged correctly or not at all.
- `src/dataset/export.test.ts`: prompts are stored once; filtering by purpose and ordering; JSONL export, one file per purpose.

Related: `claude-api.md`, `decisions.md`, `testing.md`.
