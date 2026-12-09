import { describe, expect, it } from "vitest";
import { loadConfig } from "./config.js";

describe("loadConfig", () => {
  it("defaults the Claude cap to $160 and the database to data/app.db", () => {
    expect(loadConfig({})).toEqual({ claudeMonthlyCapUsd: 160, dbPath: "data/app.db" });
  });

  it("reads the cap and database path from the environment", () => {
    expect(loadConfig({ CLAUDE_MONTHLY_CAP_USD: "120", DB_PATH: "x.db" })).toEqual({
      claudeMonthlyCapUsd: 120,
      dbPath: "x.db",
    });
  });

  it("refuses a cap that is not a positive number rather than running uncapped", () => {
    expect(() => loadConfig({ CLAUDE_MONTHLY_CAP_USD: "abc" })).toThrow();
    expect(() => loadConfig({ CLAUDE_MONTHLY_CAP_USD: "0" })).toThrow();
    expect(() => loadConfig({ CLAUDE_MONTHLY_CAP_USD: "-5" })).toThrow();
  });
});
