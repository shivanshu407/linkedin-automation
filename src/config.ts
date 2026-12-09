export interface AppConfig {
  claudeMonthlyCapUsd: number;
  dbPath: string;
}

export const DEFAULT_CLAUDE_MONTHLY_CAP_USD = 160;

export interface TelegramConfig {
  botToken: string;
  ownerChatId: number;
}

/** Telegram settings, required only by the bot. Fails with a clear message if missing. */
export function loadTelegramConfig(env: NodeJS.ProcessEnv = process.env): TelegramConfig {
  const botToken = env.TELEGRAM_BOT_TOKEN?.trim();
  const chat = env.TELEGRAM_CHAT_ID?.trim();
  if (!botToken) throw new Error("TELEGRAM_BOT_TOKEN is not set in .env");
  if (!chat || !/^-?\d+$/.test(chat)) throw new Error("TELEGRAM_CHAT_ID must be your numeric Telegram chat id");
  return { botToken, ownerChatId: Number(chat) };
}

/** Reads settings from the environment. Fails loudly on a bad cap, never silently uncapped. */
export function loadConfig(env: NodeJS.ProcessEnv = process.env): AppConfig {
  const rawCap = env.CLAUDE_MONTHLY_CAP_USD?.trim();
  const cap = rawCap ? Number(rawCap) : DEFAULT_CLAUDE_MONTHLY_CAP_USD;
  if (!Number.isFinite(cap) || cap <= 0) {
    throw new Error(`CLAUDE_MONTHLY_CAP_USD must be a positive number, got "${rawCap}"`);
  }
  return {
    claudeMonthlyCapUsd: cap,
    dbPath: env.DB_PATH?.trim() || "data/app.db",
  };
}
