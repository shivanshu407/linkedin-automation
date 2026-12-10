import { describe, expect, it, vi } from "vitest";
import { isNetworkError, withRetry } from "./net.js";

describe("withRetry", () => {
  const noPause = async () => {};

  it("retries connection drops and returns the eventual result", async () => {
    const fn = vi.fn().mockRejectedValueOnce(new TypeError("fetch failed")).mockResolvedValue("ok");
    await expect(withRetry(fn, 3, noPause)).resolves.toBe("ok");
    expect(fn).toHaveBeenCalledTimes(2);
  });

  it("gives up after the allowed retries", async () => {
    const fn = vi.fn().mockRejectedValue(new TypeError("fetch failed"));
    await expect(withRetry(fn, 2, noPause)).rejects.toThrow("fetch failed");
    expect(fn).toHaveBeenCalledTimes(3);
  });

  it("never retries an error response from the server", async () => {
    const fn = vi.fn().mockRejectedValue(new Error("Bad Request: chat not found"));
    await expect(withRetry(fn, 3, noPause)).rejects.toThrow("chat not found");
    expect(fn).toHaveBeenCalledTimes(1);
  });

  it("treats timeouts as connection errors", () => {
    expect(isNetworkError(Object.assign(new Error("t"), { name: "TimeoutError" }))).toBe(true);
    expect(isNetworkError(new Error("other"))).toBe(false);
  });
});
