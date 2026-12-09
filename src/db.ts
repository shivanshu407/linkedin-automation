import { mkdirSync } from "node:fs";
import { dirname } from "node:path";
import { DatabaseSync } from "node:sqlite";
import type { CallLog, CallRecord } from "./claude/call-log.js";
import type { SpendEntry, SpendStore } from "./claude/spend-cap.js";

export function openDb(path: string): DatabaseSync {
  if (path !== ":memory:") mkdirSync(dirname(path), { recursive: true });
  const db = new DatabaseSync(path);
  db.exec(`
    CREATE TABLE IF NOT EXISTS claude_spend (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      month TEXT NOT NULL,
      at TEXT NOT NULL,
      model TEXT NOT NULL,
      purpose TEXT NOT NULL,
      cost_usd REAL NOT NULL
    );
    CREATE INDEX IF NOT EXISTS claude_spend_month ON claude_spend (month);

    -- Dataset: every system prompt once, keyed by a hash of its exact text.
    CREATE TABLE IF NOT EXISTS prompts (
      version TEXT PRIMARY KEY,
      purpose TEXT NOT NULL,
      text TEXT NOT NULL,
      first_seen TEXT NOT NULL
    );

    -- Dataset: every Claude call in full. Never deleted; this is the raw material for testing a cheaper model.
    CREATE TABLE IF NOT EXISTS claude_calls (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      at TEXT NOT NULL,
      purpose TEXT NOT NULL,
      subject_id TEXT,
      model_requested TEXT NOT NULL,
      model_served TEXT NOT NULL,
      effort TEXT NOT NULL,
      prompt_version TEXT NOT NULL REFERENCES prompts(version),
      user_input TEXT NOT NULL,
      output_json TEXT,
      stop_reason TEXT,
      input_tokens INTEGER NOT NULL,
      output_tokens INTEGER NOT NULL,
      cache_read_tokens INTEGER NOT NULL,
      cache_write_tokens INTEGER NOT NULL,
      cost_usd REAL NOT NULL
    );
    CREATE INDEX IF NOT EXISTS claude_calls_subject ON claude_calls (subject_id);
    CREATE INDEX IF NOT EXISTS claude_calls_purpose ON claude_calls (purpose, at);
  `);
  return db;
}

export class SqliteCallLog implements CallLog {
  constructor(private readonly db: DatabaseSync) {}

  record(c: CallRecord): void {
    this.db
      .prepare("INSERT OR IGNORE INTO prompts (version, purpose, text, first_seen) VALUES (?, ?, ?, ?)")
      .run(c.promptVersion, c.purpose, c.systemPrompt, c.at);
    this.db
      .prepare(
        `INSERT INTO claude_calls (at, purpose, subject_id, model_requested, model_served, effort, prompt_version,
           user_input, output_json, stop_reason, input_tokens, output_tokens, cache_read_tokens, cache_write_tokens, cost_usd)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      )
      .run(
        c.at, c.purpose, c.subjectId, c.modelRequested, c.modelServed, c.effort, c.promptVersion,
        c.userInput, c.output == null ? null : JSON.stringify(c.output), c.stopReason,
        c.inputTokens, c.outputTokens, c.cacheReadTokens, c.cacheWriteTokens, c.costUsd,
      );
  }
}

export class SqliteSpendStore implements SpendStore {
  constructor(private readonly db: DatabaseSync) {}

  getMonthSpend(month: string): number {
    const row = this.db
      .prepare("SELECT COALESCE(SUM(cost_usd), 0) AS total FROM claude_spend WHERE month = ?")
      .get(month) as { total: number } | undefined;
    return row?.total ?? 0;
  }

  addSpend(e: SpendEntry): void {
    this.db
      .prepare("INSERT INTO claude_spend (month, at, model, purpose, cost_usd) VALUES (?, ?, ?, ?, ?)")
      .run(e.month, e.at, e.model, e.purpose, e.costUsd);
  }
}
