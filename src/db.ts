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

    -- Every LinkedIn post we have seen, so none is processed twice.
    CREATE TABLE IF NOT EXISTS posts (
      id TEXT PRIMARY KEY,
      url TEXT NOT NULL,
      text TEXT NOT NULL,
      author_name TEXT NOT NULL,
      author_headline TEXT,
      author_location TEXT,
      posted_at TEXT,
      first_seen TEXT NOT NULL,
      search_region TEXT
    );

    -- Each reading of the sending account's LinkedIn profile and posts, and the voice Claude learned from it.
    CREATE TABLE IF NOT EXISTS sender_profiles (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      linkedin_url TEXT NOT NULL,
      created_at TEXT NOT NULL,
      profile_json TEXT NOT NULL,
      posts_json TEXT NOT NULL,
      voice_json TEXT NOT NULL
    );

    -- Actions the Chrome helper performs on LinkedIn, one row each. Only created from leads the user approved.
    -- kind: comment | connect | dm. status: queued | claimed | sent | failed | cancelled.
    CREATE TABLE IF NOT EXISTS send_jobs (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      lead_id INTEGER NOT NULL REFERENCES leads(id),
      kind TEXT NOT NULL,
      target_url TEXT NOT NULL,
      text TEXT NOT NULL,
      status TEXT NOT NULL,
      after_job_id INTEGER REFERENCES send_jobs(id),
      not_before TEXT NOT NULL,
      attempts INTEGER NOT NULL DEFAULT 0,
      claimed_at TEXT,
      finished_at TEXT,
      error TEXT,
      created_at TEXT NOT NULL
    );
    CREATE INDEX IF NOT EXISTS send_jobs_status ON send_jobs (status, not_before);

    -- Small key-value state, e.g. when the last search cycle ran.
    CREATE TABLE IF NOT EXISTS app_state (
      key TEXT PRIMARY KEY,
      value TEXT NOT NULL
    );

    -- A post that qualified and was sent to the user for review.
    -- status: pending | editing | approved | skipped
    CREATE TABLE IF NOT EXISTS leads (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      post_id TEXT NOT NULL UNIQUE REFERENCES posts(id),
      score_json TEXT NOT NULL,
      status TEXT NOT NULL,
      tg_message_id INTEGER,
      created_at TEXT NOT NULL,
      decided_at TEXT
    );

    -- Every version of a lead's draft. Version 1 is Claude's first draft; later ones follow user edits.
    CREATE TABLE IF NOT EXISTS drafts (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      lead_id INTEGER NOT NULL REFERENCES leads(id),
      version INTEGER NOT NULL,
      comment TEXT NOT NULL,
      dm TEXT NOT NULL,
      instruction TEXT,
      created_at TEXT NOT NULL,
      UNIQUE (lead_id, version)
    );

    -- What the user did with each lead, in order. Part of the dataset: never deleted.
    CREATE TABLE IF NOT EXISTS lead_events (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      lead_id INTEGER NOT NULL REFERENCES leads(id),
      at TEXT NOT NULL,
      action TEXT NOT NULL,
      detail TEXT
    );
  `);
  addColumnIfMissing(db, "posts", "search_region", "TEXT");
  addColumnIfMissing(db, "posts", "author_url", "TEXT");
  return db;
}

/** For databases created before a column existed. CREATE TABLE IF NOT EXISTS never alters an existing table. */
function addColumnIfMissing(db: DatabaseSync, table: string, column: string, type: string): void {
  const cols = db.prepare(`PRAGMA table_info(${table})`).all() as unknown as { name: string }[];
  if (!cols.some((c) => c.name === column)) db.exec(`ALTER TABLE ${table} ADD COLUMN ${column} ${type}`);
}

export class AppState {
  constructor(private readonly db: DatabaseSync) {}

  get(key: string): string | undefined {
    const row = this.db.prepare("SELECT value FROM app_state WHERE key = ?").get(key) as { value: string } | undefined;
    return row?.value;
  }

  set(key: string, value: string): void {
    this.db
      .prepare("INSERT INTO app_state (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value")
      .run(key, value);
  }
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
