import { existsSync } from "node:fs";
import Anthropic from "@anthropic-ai/sdk";
import { SpendCap } from "./claude/spend-cap.js";
import type { ClaudeDeps } from "./claude/structured-call.js";
import { loadConfig } from "./config.js";
import { openDb, SqliteCallLog, SqliteSpendStore } from "./db.js";
import { LeadStore } from "./leads/store.js";

/** Wires the real database, spend cap, call log and Claude client together. */
export function createApp() {
  if (existsSync(".env")) process.loadEnvFile(".env");
  const cfg = loadConfig();
  const db = openDb(cfg.dbPath);
  const deps: ClaudeDeps = {
    client: new Anthropic(),
    cap: new SpendCap(new SqliteSpendStore(db), cfg.claudeMonthlyCapUsd),
    log: new SqliteCallLog(db),
  };
  return { cfg, db, deps, store: new LeadStore(db) };
}
