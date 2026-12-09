import { describe, expect, it } from "vitest";
import { memoryCap } from "../test-helpers.js";
import { SpendCap, SpendCapReachedError } from "./spend-cap.js";

const OPUS = "claude-opus-5-5";
// 4M output tokens on Opus 5.5 = $80
const EIGHTY_DOLLARS = { input_tokens: 0, output_tokens: 4_000_000 };

describe("SpendCap", () => {
  it("allows a call that fits under the cap", () => {
    const { cap } = memoryCap(160);
    cap.record(OPUS, "score", EIGHTY_DOLLARS);
    expect(() => cap.assertCanSpend(1)).not.toThrow();
    expect(cap.remainingUsd()).toBeCloseTo(80);
  });

  it("blocks a call whose worst case would push the month past $160", () => {
    const { cap } = memoryCap(160);
    cap.record(OPUS, "score", EIGHTY_DOLLARS);
    cap.record(OPUS, "draft", { input_tokens: 0, output_tokens: 3_995_000 }); // $79.90
    expect(() => cap.assertCanSpend(0.32)).toThrow(SpendCapReachedError);
  });

  it("starts a fresh budget in a new calendar month", () => {
    let now = new Date("2026-12-31T23:00:00Z");
    const { store } = memoryCap();
    const cap = new SpendCap(store, 160, () => now);
    cap.record(OPUS, "score", EIGHTY_DOLLARS);
    cap.record(OPUS, "score", EIGHTY_DOLLARS);
    expect(() => cap.assertCanSpend(0.01)).toThrow(SpendCapReachedError);

    now = new Date("2027-01-01T00:30:00Z");
    expect(cap.spentThisMonth()).toBe(0);
    expect(() => cap.assertCanSpend(0.01)).not.toThrow();
  });

  it("rejects a cap that is not a positive number", () => {
    const { store } = memoryCap();
    expect(() => new SpendCap(store, 0)).toThrow();
    expect(() => new SpendCap(store, Number.NaN)).toThrow();
  });
});
