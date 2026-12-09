import { mkdirSync } from "node:fs";
import { dirname } from "node:path";
import { DatabaseSync } from "node:sqlite";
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
  `);
  return db;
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
