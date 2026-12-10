/** How far automatic Claude spending may run ahead of an even pace through the month. */
export const DEFAULT_PACE_BUFFER_USD = 10;

/** Share of the current UTC calendar month that has passed, from 0 to 1. */
export function monthElapsedFraction(now: Date): number {
  const start = Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), 1);
  const end = Date.UTC(now.getUTCFullYear(), now.getUTCMonth() + 1, 1);
  return (now.getTime() - start) / (end - start);
}

/**
 * What automatic work may have spent by now: an even share of the monthly cap, plus a buffer, never more
 * than the cap. Keeps a busy week from using up the whole month's Claude budget.
 */
export function paceAllowanceUsd(capUsd: number, now: Date, bufferUsd = DEFAULT_PACE_BUFFER_USD): number {
  return Math.min(capUsd, capUsd * monthElapsedFraction(now) + bufferUsd);
}
