import Anthropic from "@anthropic-ai/sdk";
import { betaZodOutputFormat } from "@anthropic-ai/sdk/helpers/beta/zod";
import type { z } from "zod";
import { worstCaseCost } from "./pricing.js";
import type { SpendCap } from "./spend-cap.js";

export const MODEL = "claude-opus-5-5";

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
  system: string;
  user: string;
  schema: S;
  effort: "low" | "medium" | "high";
  maxTokens: number;
}

/**
 * One Claude call that returns JSON matching `schema`.
 * The monthly cap is checked against the call's worst-case cost before sending, and the real
 * cost is recorded afterwards, including for refusals and malformed output, which still bill.
 */
export async function structuredCall<S extends z.ZodType>(
  client: Anthropic,
  cap: SpendCap,
  opts: StructuredCallOptions<S>,
): Promise<z.infer<S>> {
  // ~3 characters per token over-estimates English input, which keeps the cap check conservative.
  const inputEstimate = Math.ceil((opts.system.length + opts.user.length) / 3);
  cap.assertCanSpend(worstCaseCost(MODEL, inputEstimate, opts.maxTokens));

  const response = await client.beta.messages.parse({
    model: MODEL,
    max_tokens: opts.maxTokens,
    betas: ["server-side-fallback-2026-07-01"],
    fallbacks: "default",
    system: [{ type: "text", text: opts.system, cache_control: { type: "ephemeral" } }],
    messages: [{ role: "user", content: opts.user }],
    output_config: { effort: opts.effort, format: betaZodOutputFormat(opts.schema) },
  });

  cap.record(response.model, opts.purpose, response.usage);

  if (response.stop_reason === "refusal") {
    throw new ClaudeRefusedError(response.stop_details?.category);
  }
  if (response.parsed_output == null) {
    throw new ClaudeOutputError(response.stop_reason);
  }
  return response.parsed_output as z.infer<S>;
}
