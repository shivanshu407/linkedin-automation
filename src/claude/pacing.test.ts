import { describe, expect, it } from "vitest";
import { monthElapsedFraction, paceAllowanceUsd } from "./pacing.js";

describe("pacing", () => {
  it("measures how much of the UTC month has passed", () => {
    expect(monthElapsedFraction(new Date("2026-12-01T00:00:00Z"))).toBe(0);
    expect(monthElapsedFraction(new Date("2026-12-16T12:00:00Z"))).toBeCloseTo(0.5, 5);
  });

  it("allows an even share of the cap plus a buffer, never more than the cap", () => {
    expect(paceAllowanceUsd(160, new Date("2026-12-01T00:00:00Z"))).toBe(10);
    expect(paceAllowanceUsd(160, new Date("2026-12-16T12:00:00Z"))).toBeCloseTo(90, 5);
    expect(paceAllowanceUsd(160, new Date("2026-12-31T23:59:00Z"))).toBe(160);
  });
});
