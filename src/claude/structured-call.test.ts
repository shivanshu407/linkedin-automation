import { describe, expect, it } from "vitest";
import { z } from "zod";
import { readDataset } from "../dataset/export.js";
import { memoryDeps } from "../test-helpers.js";
import { promptVersion } from "./call-log.js";
import { SpendCapReachedError } from "./spend-cap.js";
import { ClaudeOutputError, ClaudeRefusedError, structuredCall } from "./structured-call.js";

const schema = z.object({ ok: z.boolean() });
const opts = {
  purpose: "test",
  subjectId: "post-1",
  system: "sys",
  user: "hi",
  schema,
  effort: "low" as const,
  maxTokens: 8000,
};

describe("structuredCall", () => {
  it("returns the parsed output and records what the call cost", async () => {
    const { deps, cap } = memoryDeps({ parsed_output: { ok: true }, usage: { input_tokens: 1_000_000, output_tokens: 0 } });
    await expect(structuredCall(deps, opts)).resolves.toEqual({ ok: true });
    expect(cap.spentThisMonth()).toBeCloseTo(4);
  });

  it("never calls Claude once the monthly cap is reached", async () => {
    const { deps, cap, parse } = memoryDeps({ parsed_output: { ok: true } }, 160);
    cap.record("claude-opus-5-5", "earlier", { input_tokens: 0, output_tokens: 8_000_000 }); // $160
    await expect(structuredCall(deps, opts)).rejects.toThrow(SpendCapReachedError);
    expect(parse).not.toHaveBeenCalled();
  });

  it("records the cost of a refusal and reports it as an error", async () => {
    const { deps, cap } = memoryDeps({
      stop_reason: "refusal",
      stop_details: { category: "cyber" },
      parsed_output: null,
      usage: { input_tokens: 1_000_000, output_tokens: 0 },
    });
    await expect(structuredCall(deps, opts)).rejects.toThrow(ClaudeRefusedError);
    expect(cap.spentThisMonth()).toBeCloseTo(4);
  });

  it("reports missing structured output as an error", async () => {
    const { deps } = memoryDeps({ stop_reason: "max_tokens", parsed_output: null });
    await expect(structuredCall(deps, opts)).rejects.toThrow(ClaudeOutputError);
  });

  it("charges a fallback model's tokens at that model's price", async () => {
    const { deps, cap } = memoryDeps({
      model: "claude-opus-5",
      parsed_output: { ok: true },
      usage: { input_tokens: 1_000_000, output_tokens: 0 },
    });
    await structuredCall(deps, opts);
    expect(cap.spentThisMonth()).toBeCloseTo(5);
  });

  it("asks for Opus 5.5 with the cached system prompt, refusal fallbacks and the requested effort", async () => {
    const { deps, parse } = memoryDeps({ parsed_output: { ok: true } });
    await structuredCall(deps, opts);
    const params = parse.mock.calls[0]![0];
    expect(params.model).toBe("claude-opus-5-5");
    expect(params.fallbacks).toBe("default");
    expect(params.betas).toContain("server-side-fallback-2026-07-01");
    expect(params.system[0]).toMatchObject({ text: "sys", cache_control: { type: "ephemeral" } });
    expect(params.output_config.effort).toBe("low");
  });
});

describe("structuredCall dataset logging", () => {
  it("keeps the full input, output, prompt version and cost of every successful call", async () => {
    const { deps, db } = memoryDeps({ parsed_output: { ok: true }, usage: { input_tokens: 1_000_000, output_tokens: 0 } });
    await structuredCall(deps, opts);
    const [row] = readDataset(db);
    expect(row).toMatchObject({
      purpose: "test",
      subject_id: "post-1",
      prompt_version: promptVersion("sys"),
      model: "claude-opus-5-5",
      effort: "low",
      system: "sys",
      input: "hi",
      output: { ok: true },
      stop_reason: "end_turn",
    });
    expect(row!.cost_usd).toBeCloseTo(4);
  });

  it("keeps refusals too, with no output", async () => {
    const { deps, db } = memoryDeps({ stop_reason: "refusal", stop_details: { category: "cyber" }, parsed_output: null });
    await expect(structuredCall(deps, opts)).rejects.toThrow(ClaudeRefusedError);
    expect(readDataset(db)).toMatchObject([{ output: null, stop_reason: "refusal" }]);
  });

  it("logs nothing when the cap blocks the call", async () => {
    const { deps, db, cap } = memoryDeps({ parsed_output: { ok: true } }, 160);
    cap.record("claude-opus-5-5", "earlier", { input_tokens: 0, output_tokens: 8_000_000 });
    await expect(structuredCall(deps, opts)).rejects.toThrow(SpendCapReachedError);
    expect(readDataset(db)).toEqual([]);
  });
});
