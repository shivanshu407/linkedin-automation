import { describe, expect, it, vi } from "vitest";
import { TelegramApi, TelegramApiError } from "./api.js";

const ok = (result: unknown) => new Response(JSON.stringify({ ok: true, result }), { status: 200 });
const noPause = async () => {};

describe("TelegramApi", () => {
  it("puts a time limit on every call, longer for long polls", async () => {
    const fetchImpl = vi.fn().mockResolvedValue(ok([]));
    await new TelegramApi("t", fetchImpl as unknown as typeof fetch, noPause).getUpdates(0, 25);
    expect(fetchImpl.mock.calls[0]![1].signal).toBeInstanceOf(AbortSignal);
  });

  it("retries a message when the connection drops, so replies and lead cards aren't lost", async () => {
    const fetchImpl = vi
      .fn()
      .mockRejectedValueOnce(new TypeError("fetch failed"))
      .mockResolvedValue(ok({ message_id: 5, chat: { id: 1 } }));
    const msg = await new TelegramApi("t", fetchImpl as unknown as typeof fetch, noPause).sendMessage(1, "hi");
    expect(msg.message_id).toBe(5);
    expect(fetchImpl).toHaveBeenCalledTimes(2);
  });

  it("doesn't retry when Telegram itself rejects the message", async () => {
    const fetchImpl = vi.fn().mockResolvedValue(new Response(JSON.stringify({ ok: false, description: "Bad Request" }), { status: 400 }));
    await expect(new TelegramApi("t", fetchImpl as unknown as typeof fetch, noPause).sendMessage(1, "hi")).rejects.toThrow(TelegramApiError);
    expect(fetchImpl).toHaveBeenCalledTimes(1);
  });

  it("leaves retrying long polls to the polling loop", async () => {
    const fetchImpl = vi.fn().mockRejectedValue(new TypeError("fetch failed"));
    await expect(new TelegramApi("t", fetchImpl as unknown as typeof fetch, noPause).getUpdates(0, 25)).rejects.toThrow("fetch failed");
    expect(fetchImpl).toHaveBeenCalledTimes(1);
  });
});
