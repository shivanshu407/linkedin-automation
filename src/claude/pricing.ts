// US$ per million tokens. Source: Anthropic's published API prices (claude-api skill, cached 2026-11-03).
// Cache writes use the standard multipliers on the input price: 1.25x for 5-minute, 2x for 1-hour.
export interface ModelPrice {
  inputPerM: number;
  outputPerM: number;
  cacheReadPerM: number;
}

const PRICES: Record<string, ModelPrice> = {
  "claude-opus-5-5": { inputPerM: 4, outputPerM: 20, cacheReadPerM: 0.2 },
  "claude-opus-5": { inputPerM: 5, outputPerM: 25, cacheReadPerM: 0.5 },
  "claude-sonnet-5-5": { inputPerM: 2, outputPerM: 10, cacheReadPerM: 0.1 },
  "claude-haiku-5-5": { inputPerM: 0.1, outputPerM: 0.5, cacheReadPerM: 0.01 },
};

// A refusal fallback can route to a model not listed above. Charge such calls at the highest
// current widely available price (Fable 5.1), so the spend cap only ever errs on the side of stopping early.
const UNKNOWN_MODEL_PRICE: ModelPrice = { inputPerM: 10, outputPerM: 50, cacheReadPerM: 1 };

export function priceFor(model: string): ModelPrice {
  return PRICES[model] ?? UNKNOWN_MODEL_PRICE;
}

export interface UsageLike {
  input_tokens: number;
  output_tokens: number;
  cache_read_input_tokens?: number | null;
  cache_creation_input_tokens?: number | null;
  cache_creation?: { ephemeral_5m_input_tokens: number; ephemeral_1h_input_tokens: number } | null;
}

export function costOfUsage(model: string, usage: UsageLike): number {
  const p = priceFor(model);
  const write1h = usage.cache_creation?.ephemeral_1h_input_tokens ?? 0;
  const write5m = usage.cache_creation
    ? usage.cache_creation.ephemeral_5m_input_tokens
    : (usage.cache_creation_input_tokens ?? 0);
  const tokensCost =
    usage.input_tokens * p.inputPerM +
    usage.output_tokens * p.outputPerM +
    (usage.cache_read_input_tokens ?? 0) * p.cacheReadPerM +
    write5m * p.inputPerM * 1.25 +
    write1h * p.inputPerM * 2;
  return tokensCost / 1_000_000;
}

/** Most a single call can cost: every input token uncached plus a full max_tokens of output. */
export function worstCaseCost(model: string, inputTokensEstimate: number, maxTokens: number): number {
  const p = priceFor(model);
  return (inputTokensEstimate * p.inputPerM * 1.25 + maxTokens * p.outputPerM) / 1_000_000;
}
