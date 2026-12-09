import { describe, expect, it } from "vitest";
import { z } from "zod";
import { fakeClient, memoryCap } from "../test-helpers.js";
import { SpendCapReachedError } from "./spend-cap.js";
import { ClaudeOutputError, ClaudeRefusedError, structuredCall } from "./structured-call.js";

const schema = z.object({ ok: z.boolean() });
const opts = { purpose: "test", system: "sys", user: "hi", schema, effort: "low" as const, maxTokens: 8000 };

describe("structuredCall", () => {
  it("returns the parsed output and records what the call cost", async () => {
    const { cap } = memoryCap();
    const { client } = fakeClient({ parsed_output: { ok: true }, usage: { input_tokens: 1_000_000, output_tokens: 0 } });
    await expect(structuredCall(client, cap, opts)).resolves.toEqual({ ok: true });
    expect(cap.spentThisMonth()).toBeCloseTo(4);
  });

  it("never calls Claude once the monthly cap is reached", async () => {
    const { cap } = memoryCap(160);
    cap.record("claude-opus-5-5", "earlier", { input_tokens: 0, output_tokens: 8_000_000 }); // $160
    const { client, parse } = fakeClient({ parsed_output: { ok: true } });
    await expect(structuredCall(client, cap, opts)).rejects.toThrow(SpendCapReachedError);
    expect(parse).not.toHaveBeenCalled();
  });

  it("records the cost of a refusal and reports it as an error", async () => {
    const { cap } = memoryCap();
    const { client } = fakeClient({
      stop_reason: "refusal",
      stop_details: { category: "cyber" },
      parsed_output: null,
      usage: { input_tokens: 1_000_000, output_tokens: 0 },
    });
    await expect(structuredCall(client, cap, opts)).rejects.toThrow(ClaudeRefusedError);
    expect(cap.spentThisMonth()).toBeCloseTo(4);
  });

  it("reports missing structured output as an error", async () => {
    const { cap } = memoryCap();
    const { client } = fakeClient({ stop_reason: "max_tokens", parsed_output: null });
    await expect(structuredCall(client, cap, opts)).rejects.toThrow(ClaudeOutputError);
  });

  it("charges a fallback model's tokens at that model's price", async () => {
    const { cap } = memoryCap();
    const { client } = fakeClient({
      model: "claude-opus-5",
      parsed_output: { ok: true },
      usage: { input_tokens: 1_000_000, output_tokens: 0 },
    });
    await structuredCall(client, cap, opts);
    expect(cap.spentThisMonth()).toBeCloseTo(5);
  });

  it("asks for Opus 5.5 with the cached system prompt, refusal fallbacks and the requested effort", async () => {
    const { cap } = memoryCap();
    const { client, parse } = fakeClient({ parsed_output: { ok: true } });
    await structuredCall(client, cap, opts);
    const params = parse.mock.calls[0]![0];
    expect(params.model).toBe("claude-opus-5-5");
    expect(params.fallbacks).toBe("default");
    expect(params.betas).toContain("server-side-fallback-2026-07-01");
    expect(params.system[0]).toMatchObject({ text: "sys", cache_control: { type: "ephemeral" } });
    expect(params.output_config.effort).toBe("low");
  });
});
