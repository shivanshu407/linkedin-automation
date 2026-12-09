import { mkdtempSync, readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { promptVersion, type CallRecord } from "../claude/call-log.js";
import { openDb, SqliteCallLog } from "../db.js";
import { exportDataset, readDataset } from "./export.js";

function call(overrides: Partial<CallRecord>): CallRecord {
  return {
    at: "2026-12-09T10:00:00Z",
    purpose: "score",
    subjectId: "post-1",
    modelRequested: "claude-opus-5-5",
    modelServed: "claude-opus-5-5",
    effort: "low",
    promptVersion: promptVersion("scorer prompt v1"),
    systemPrompt: "scorer prompt v1",
    userInput: "Score this post",
    output: { fit_score: 8 },
    stopReason: "end_turn",
    inputTokens: 100,
    outputTokens: 50,
    cacheReadTokens: 0,
    cacheWriteTokens: 0,
    costUsd: 0.001,
    ...overrides,
  };
}

describe("promptVersion", () => {
  it("is the same for the same prompt text and different when the text changes", () => {
    expect(promptVersion("a")).toBe(promptVersion("a"));
    expect(promptVersion("a")).not.toBe(promptVersion("a "));
  });
});

describe("dataset", () => {
  it("stores each system prompt once however many calls use it", () => {
    const db = openDb(":memory:");
    const log = new SqliteCallLog(db);
    log.record(call({}));
    log.record(call({ subjectId: "post-2" }));
    const { n } = db.prepare("SELECT COUNT(*) AS n FROM prompts").get() as { n: number };
    expect(n).toBe(1);
    expect(readDataset(db)).toHaveLength(2);
  });

  it("filters by purpose and keeps calls in the order they happened", () => {
    const db = openDb(":memory:");
    const log = new SqliteCallLog(db);
    log.record(call({ subjectId: "a" }));
    log.record(call({ purpose: "draft", subjectId: "a", systemPrompt: "drafter", promptVersion: promptVersion("drafter") }));
    log.record(call({ subjectId: "b" }));
    expect(readDataset(db, "score").map((r) => r.subject_id)).toEqual(["a", "b"]);
    expect(readDataset(db, "draft")).toMatchObject([{ system: "drafter" }]);
  });

  it("exports one JSONL file per purpose, one example per line", () => {
    const db = openDb(":memory:");
    const log = new SqliteCallLog(db);
    log.record(call({ subjectId: "a" }));
    log.record(call({ subjectId: "b", output: null, stopReason: "refusal" }));
    log.record(call({ purpose: "draft", systemPrompt: "drafter", promptVersion: promptVersion("drafter"), output: { dm: "hi" } }));

    const dir = mkdtempSync(join(tmpdir(), "dataset-"));
    expect(exportDataset(db, dir)).toEqual({ score: 2, draft: 1 });

    const lines = readFileSync(join(dir, "score.jsonl"), "utf8").trim().split("\n").map((l) => JSON.parse(l));
    expect(lines).toMatchObject([
      { subject_id: "a", system: "scorer prompt v1", input: "Score this post", output: { fit_score: 8 } },
      { subject_id: "b", output: null, stop_reason: "refusal" },
    ]);
  });
});
