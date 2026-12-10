// Network helpers shared by the Apify and Telegram clients. On 2026-12-10 a dropped connection left an Apify
// request hanging forever, which kept the search cycle "running" and blocked every later search. Every call
// now has a time limit, and connection errors (not API errors) can be retried.

/** True for failures of the connection itself (reset, DNS, timeout), as opposed to an error response. */
export function isNetworkError(err: unknown): boolean {
  if (err instanceof TypeError) return true; // fetch failed: ECONNRESET, ENOTFOUND, ...
  const name = (err as { name?: string } | null)?.name;
  return name === "AbortError" || name === "TimeoutError";
}

/** Runs `fn`, retrying connection errors up to `retries` times with the given pauses between tries. */
export async function withRetry<T>(
  fn: () => Promise<T>,
  retries: number,
  pause: (ms: number) => Promise<unknown>,
  delaysMs: number[] = [2_000, 5_000, 10_000],
): Promise<T> {
  for (let attempt = 0; ; attempt++) {
    try {
      return await fn();
    } catch (err) {
      if (attempt >= retries || !isNetworkError(err)) throw err;
      await pause(delaysMs[Math.min(attempt, delaysMs.length - 1)]!);
    }
  }
}
