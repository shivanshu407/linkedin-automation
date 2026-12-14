import Anthropic from "@anthropic-ai/sdk";
import { betaZodOutputFormat } from "@anthropic-ai/sdk/helpers/beta/zod";
import type { z } from "zod";
import { promptVersion, type CallLog } from "./call-log.js";
import { worstCaseCost } from "./pricing.js";
import type { SpendCap } from "./spend-cap.js";
import type { VoiceProfile } from "./voice.js";

export const MODEL = "claude-opus-5-5";
/** Cheap first-pass model, used only for the yes/no buyer gate (approved by the user 2026-12-09). */
export const GATE_MODEL = "claude-haiku-5-5";

// Server-side refusal fallbacks exist for these models only; Haiku 5.5 has none, so it gets no fallback params.
const FALLBACK_MODELS = new Set(["claude-opus-5-5", "claude-sonnet-5-5"]);

/** What every Claude call needs: the client, the monthly cap, and the log that keeps the data. */
export interface ClaudeDeps {
  /** Recheck immediately before any paid work, including Telegram edits. */
  paused?: () => boolean;
  client: Anthropic;
  cap: SpendCap;
  log: CallLog;
  /** The sending person's voice, if their LinkedIn profile has been read. Drafts use it. */
  voice?: () => VoiceProfile | undefined;
  /** The sender's experience and post texts, so drafts can cite real past work. */
  background?: () => string | undefined;
}

export class ClaudeRefusedError extends Error {
  constructor(readonly category: string | null | undefined) {
    super(`Claude declined the request (category: ${category ?? "unknown"})`);
    this.name = "ClaudeRefusedError";
  }
}

export class ClaudeOutputError extends Error {
  constructor(readonly stopReason: string | null) {
    super(`Claude returned no valid structured output (stop_reason: ${stopReason ?? "unknown"})`);
    this.name = "ClaudeOutputError";
  }
}

export interface StructuredCallOptions<S extends z.ZodType> {
  purpose: string;
  /** What the call is about, e.g. the LinkedIn post id, so dataset rows can be joined to decisions and outcomes. */
  subjectId?: string;
  system: string;
  user: string;
  schema: S;
  effort: "low" | "medium" | "high";
  maxTokens: number;
  /** Defaults to MODEL (Opus 5.5). */
  model?: string;
}

/**
 * One Claude call that returns JSON matching `schema`.
 * The monthly cap is checked against the call's worst-case cost before sending. Afterwards the real
 * cost is recorded, and the full input and output are logged. Both happen for refusals and malformed
 * output too, which still bill and are useful data.
 */
const pending = new WeakMap<ClaudeDeps, Promise<void>>();

export async function structuredCall<S extends z.ZodType>(
  deps: ClaudeDeps,
  opts: StructuredCallOptions<S>,
): Promise<z.infer<S>> {
  // Serialize the office controller's spend checks through settlement, including manual requests.
  if (!deps.paused) return performCall(deps, opts);
  const previous = pending.get(deps);
  let release!: () => void;
  const turn = new Promise<void>((resolve) => { release = resolve; });
  pending.set(deps, turn);
  try {
    await previous;
    if (deps.paused()) throw new Error("Office workflow paused");
    return await performCall(deps, opts);
  } finally {
    release();
    if (pending.get(deps) === turn) pending.delete(deps);
  }
}

async function performCall<S extends z.ZodType>(
  deps: ClaudeDeps,
  opts: StructuredCallOptions<S>,
): Promise<z.infer<S>> {
  // ~3 characters per token over-estimates English input, which keeps the cap check conservative.
  const inputEstimate = Math.ceil((opts.system.length + opts.user.length) / 3);
  const model = opts.model ?? MODEL;
  deps.cap.assertCanSpend(worstCaseCost(model, inputEstimate, opts.maxTokens));

  const response = await deps.client.beta.messages.parse({
    model,
    max_tokens: opts.maxTokens,
    ...(FALLBACK_MODELS.has(model) ? { betas: ["server-side-fallback-2026-07-01"], fallbacks: "default" as const } : {}),
    system: [{ type: "text", text: opts.system, cache_control: { type: "ephemeral" } }],
    messages: [{ role: "user", content: opts.user }],
    output_config: { effort: opts.effort, format: betaZodOutputFormat(opts.schema) },
  });

  const costUsd = deps.cap.record(response.model, opts.purpose, response.usage);
  const u = response.usage;
  deps.log.record({
    at: new Date().toISOString(),
    purpose: opts.purpose,
    subjectId: opts.subjectId ?? null,
    modelRequested: model,
    modelServed: response.model,
    effort: opts.effort,
    promptVersion: promptVersion(opts.system),
    systemPrompt: opts.system,
    userInput: opts.user,
    output: response.parsed_output ?? null,
    stopReason: response.stop_reason ?? null,
    inputTokens: u.input_tokens,
    outputTokens: u.output_tokens,
    cacheReadTokens: u.cache_read_input_tokens ?? 0,
    cacheWriteTokens: u.cache_creation_input_tokens ?? 0,
    costUsd,
  });

  if (response.stop_reason === "refusal") {
    throw new ClaudeRefusedError(response.stop_details?.category);
  }
  if (response.parsed_output == null) {
    throw new ClaudeOutputError(response.stop_reason);
  }
  return response.parsed_output as z.infer<S>;
}
