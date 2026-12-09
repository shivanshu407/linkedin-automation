import { createHash } from "node:crypto";

/** One Claude call, kept in full so it can later become training or evaluation data. */
export interface CallRecord {
  at: string;
  purpose: string;
  subjectId: string | null;
  modelRequested: string;
  modelServed: string;
  effort: string;
  promptVersion: string;
  systemPrompt: string;
  userInput: string;
  output: unknown | null;
  stopReason: string | null;
  inputTokens: number;
  outputTokens: number;
  cacheReadTokens: number;
  cacheWriteTokens: number;
  costUsd: number;
}

export interface CallLog {
  record(call: CallRecord): void;
}

/** Short, stable id for a system prompt's exact text, so every output can be traced to the prompt that produced it. */
export function promptVersion(systemPrompt: string): string {
  return createHash("sha256").update(systemPrompt).digest("hex").slice(0, 12);
}
