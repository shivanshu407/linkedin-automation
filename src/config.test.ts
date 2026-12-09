import { describe, expect, it } from "vitest";
import { loadConfig, loadTelegramConfig } from "./config.js";

describe("loadTelegramConfig", () => {
  it("reads the bot token and the owner's numeric chat id", () => {
    expect(loadTelegramConfig({ TELEGRAM_BOT_TOKEN: "t", TELEGRAM_CHAT_ID: "848569172" })).toEqual({
      botToken: "t",
      ownerChatId: 848569172,
    });
  });

  it("refuses to start without a token or with a non-numeric chat id", () => {
    expect(() => loadTelegramConfig({ TELEGRAM_CHAT_ID: "1" })).toThrow(/TELEGRAM_BOT_TOKEN/);
    expect(() => loadTelegramConfig({ TELEGRAM_BOT_TOKEN: "t", TELEGRAM_CHAT_ID: "me" })).toThrow(/TELEGRAM_CHAT_ID/);
  });
});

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
