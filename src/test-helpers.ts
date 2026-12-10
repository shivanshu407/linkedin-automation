import type Anthropic from "@anthropic-ai/sdk";
import { vi } from "vitest";
import { SpendCap } from "./claude/spend-cap.js";
import type { ClaudeDeps } from "./claude/structured-call.js";
import { openDb, SqliteCallLog, SqliteSpendStore } from "./db.js";

export function memoryCap(capUsd = 160, now: () => Date = () => new Date("2026-12-09T10:00:00Z")) {
  const store = new SqliteSpendStore(openDb(":memory:"));
  return { store, cap: new SpendCap(store, capUsd, now) };
}

export interface FakeResponse {
  model?: string;
  stop_reason?: string;
  stop_details?: { category: string | null } | null;
  parsed_output: unknown;
  usage?: { input_tokens: number; output_tokens: number; cache_read_input_tokens?: number };
}

function toMessage(res: FakeResponse) {
  return {
    model: res.model ?? "claude-opus-5-5",
    stop_reason: res.stop_reason ?? "end_turn",
    stop_details: res.stop_details ?? null,
    parsed_output: res.parsed_output,
    usage: res.usage ?? { input_tokens: 1000, output_tokens: 500, cache_read_input_tokens: 0 },
  };
}

/**
 * A stand-in for the Anthropic client. Given one response, every call returns it; given a list,
 * calls return them in order and then keep returning the last.
 */
export function fakeClient(res: FakeResponse | FakeResponse[]) {
  const list = Array.isArray(res) ? res : [res];
  const parse = vi.fn().mockResolvedValue(toMessage(list[list.length - 1]!));
  for (const r of list) parse.mockResolvedValueOnce(toMessage(r));
  const client = { beta: { messages: { parse } } } as unknown as Anthropic;
  return { client, parse };
}

/** Full Claude dependencies over one in-memory database, with a fake client. */
export function memoryDeps(res: FakeResponse | FakeResponse[], capUsd = 160) {
  const db = openDb(":memory:");
  const cap = new SpendCap(new SqliteSpendStore(db), capUsd, () => new Date("2026-12-09T10:00:00Z"));
  const { client, parse } = fakeClient(res);
  const deps: ClaudeDeps = { client, cap, log: new SqliteCallLog(db) };
  return { deps, db, cap, parse };
}
