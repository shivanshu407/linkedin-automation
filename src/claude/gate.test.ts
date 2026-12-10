import { describe, expect, it } from "vitest";
import { readDataset } from "../dataset/export.js";
import { samplePost } from "../leads/fixtures.js";
import { memoryDeps } from "../test-helpers.js";
import { gatePost } from "./gate.js";

describe("gatePost", () => {
  it("asks Haiku a yes/no at low effort, without refusal-fallback params, and logs it as a gate call", async () => {
    const { deps, parse, db, cap } = memoryDeps({
      parsed_output: { buyer: true, reason: "wants an app" },
      model: "claude-haiku-5-5",
      usage: { input_tokens: 1_000_000, output_tokens: 0 },
    });
    await expect(gatePost(deps, samplePost)).resolves.toEqual({ buyer: true, reason: "wants an app" });
    const params = parse.mock.calls[0]![0];
    expect(params.model).toBe("claude-haiku-5-5");
    expect(params.output_config.effort).toBe("low");
    expect(params.fallbacks).toBeUndefined();
    expect(params.betas).toBeUndefined();
    expect(params.messages[0].content).toContain(`<post_text>\n${samplePost.text}\n</post_text>`);
    expect(readDataset(db, "gate")).toMatchObject([{ model: "claude-haiku-5-5", subject_id: samplePost.id }]);
    expect(cap.spentThisMonth()).toBeCloseTo(0.1); // Haiku 5.5 input: $0.10 per million tokens
  });
});
