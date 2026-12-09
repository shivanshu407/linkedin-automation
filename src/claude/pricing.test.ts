import { describe, expect, it } from "vitest";
import { costOfUsage, worstCaseCost } from "./pricing.js";

describe("costOfUsage", () => {
  it("prices Opus 5.5 input at $4 and output at $20 per million tokens", () => {
    expect(costOfUsage("claude-opus-5-5", { input_tokens: 1_000_000, output_tokens: 1_000_000 })).toBeCloseTo(24);
  });

  it("charges cache reads at $0.20 per million on Opus 5.5", () => {
    const usage = { input_tokens: 0, output_tokens: 0, cache_read_input_tokens: 1_000_000 };
    expect(costOfUsage("claude-opus-5-5", usage)).toBeCloseTo(0.2);
  });

  it("charges 5-minute cache writes at 1.25x and 1-hour writes at 2x the input price", () => {
    const usage = {
      input_tokens: 0,
      output_tokens: 0,
      cache_creation: { ephemeral_5m_input_tokens: 1_000_000, ephemeral_1h_input_tokens: 1_000_000 },
    };
    expect(costOfUsage("claude-opus-5-5", usage)).toBeCloseTo(5 + 8);
  });

  it("falls back to cache_creation_input_tokens when the breakdown is missing", () => {
    const usage = { input_tokens: 0, output_tokens: 0, cache_creation_input_tokens: 1_000_000 };
    expect(costOfUsage("claude-opus-5-5", usage)).toBeCloseTo(5);
  });

  it("charges an unknown model at the conservative top price", () => {
    expect(costOfUsage("claude-something-new", { input_tokens: 1_000_000, output_tokens: 0 })).toBeCloseTo(10);
  });
});

describe("worstCaseCost", () => {
  it("assumes uncached input written to cache plus a full max_tokens of output", () => {
    // 10k input * $4 * 1.25 + 16k output * $20, per million
    expect(worstCaseCost("claude-opus-5-5", 10_000, 16_000)).toBeCloseTo(0.05 + 0.32);
  });
});
