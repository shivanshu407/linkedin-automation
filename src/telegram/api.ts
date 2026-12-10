import { withRetry } from "../net.js";
// Minimal Telegram Bot API client over fetch. Only the calls this bot needs.

export interface InlineButton {
  text: string;
  callback_data?: string;
  url?: string;
}

export interface TgMessage {
  message_id: number;
  chat: { id: number };
  text?: string;
}

export interface TgUpdate {
  update_id: number;
  message?: TgMessage;
  callback_query?: { id: string; data?: string; message?: TgMessage; from: { id: number } };
}

export interface SendOptions {
  buttons?: InlineButton[][];
  forceReply?: boolean;
  html?: boolean;
}

/** What the bot needs from Telegram. A fake implements it in tests. */
export interface TelegramPort {
  sendMessage(chatId: number, text: string, opts?: SendOptions): Promise<TgMessage>;
  editMessageText(chatId: number, messageId: number, text: string, opts?: SendOptions): Promise<void>;
  answerCallback(callbackId: string, text?: string): Promise<void>;
  getUpdates(offset: number, timeoutSec: number): Promise<TgUpdate[]>;
}

export class TelegramApiError extends Error {
  constructor(readonly method: string, readonly description: string) {
    super(`Telegram ${method} failed: ${description}`);
    this.name = "TelegramApiError";
  }
}

function replyMarkup(opts?: SendOptions): Record<string, unknown> | undefined {
  if (opts?.buttons) return { inline_keyboard: opts.buttons };
  if (opts?.forceReply) return { force_reply: true };
  return undefined;
}

export class TelegramApi implements TelegramPort {
  constructor(
    private readonly token: string,
    private readonly fetchImpl: typeof fetch = fetch,
    private readonly pause: (ms: number) => Promise<unknown> = (ms) => new Promise((r) => setTimeout(r, ms)),
  ) {}

  /**
   * Every call has a time limit (long polls get their poll time plus 15s). Messages and edits retry
   * connection drops twice, so a flaky line doesn't lose a lead card or a reply; a rare duplicate is the
   * lesser evil. getUpdates isn't retried here because the polling loop already retries it.
   */
  private call<T>(method: string, body: Record<string, unknown>): Promise<T> {
    const once = () => this.request<T>(method, body);
    return method === "getUpdates" ? once() : withRetry(once, 2, this.pause);
  }

  private async request<T>(method: string, body: Record<string, unknown>): Promise<T> {
    const timeoutMs = method === "getUpdates" ? (Number(body.timeout ?? 0) + 15) * 1000 : 30_000;
    const res = await this.fetchImpl(`https://api.telegram.org/bot${this.token}/${method}`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(body),
      signal: AbortSignal.timeout(timeoutMs),
    });
    const json = (await res.json()) as { ok: boolean; result?: T; description?: string };
    if (!json.ok) throw new TelegramApiError(method, json.description ?? `HTTP ${res.status}`);
    return json.result as T;
  }

  sendMessage(chatId: number, text: string, opts?: SendOptions): Promise<TgMessage> {
    return this.call("sendMessage", {
      chat_id: chatId,
      text,
      parse_mode: opts?.html ? "HTML" : undefined,
      reply_markup: replyMarkup(opts),
      link_preview_options: { is_disabled: true },
    });
  }

  async editMessageText(chatId: number, messageId: number, text: string, opts?: SendOptions): Promise<void> {
    await this.call("editMessageText", {
      chat_id: chatId,
      message_id: messageId,
      text,
      parse_mode: opts?.html ? "HTML" : undefined,
      reply_markup: opts?.buttons ? { inline_keyboard: opts.buttons } : undefined,
      link_preview_options: { is_disabled: true },
    });
  }

  async answerCallback(callbackId: string, text?: string): Promise<void> {
    await this.call("answerCallbackQuery", { callback_query_id: callbackId, text });
  }

  getUpdates(offset: number, timeoutSec: number): Promise<TgUpdate[]> {
    return this.call("getUpdates", { offset, timeout: timeoutSec, allowed_updates: ["message", "callback_query"] });
  }
}
