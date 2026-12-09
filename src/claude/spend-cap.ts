import { costOfUsage, type UsageLike } from "./pricing.js";

export interface SpendEntry {
  month: string;
  at: string;
  model: string;
  purpose: string;
  costUsd: number;
}

export interface SpendStore {
  getMonthSpend(month: string): number;
  addSpend(entry: SpendEntry): void;
}

export class SpendCapReachedError extends Error {
  constructor(
    readonly spentUsd: number,
    readonly capUsd: number,
    readonly nextCallMaxUsd: number,
  ) {
    super(
      `Claude monthly cap reached: $${spentUsd.toFixed(2)} spent of $${capUsd.toFixed(2)}; ` +
        `the next call could cost up to $${nextCallMaxUsd.toFixed(2)}.`,
    );
    this.name = "SpendCapReachedError";
  }
}

/**
 * Hard monthly ceiling on Claude spend. Months are calendar months in UTC.
 * A call is allowed only if its worst-case cost still fits under the cap.
 */
export class SpendCap {
  constructor(
    private readonly store: SpendStore,
    readonly capUsd: number,
    private readonly now: () => Date = () => new Date(),
  ) {
    if (!Number.isFinite(capUsd) || capUsd <= 0) {
      throw new Error(`Invalid Claude monthly cap: ${capUsd}`);
    }
  }

  monthKey(): string {
    return this.now().toISOString().slice(0, 7);
  }

  spentThisMonth(): number {
    return this.store.getMonthSpend(this.monthKey());
  }

  remainingUsd(): number {
    return Math.max(0, this.capUsd - this.spentThisMonth());
  }

  assertCanSpend(maxCostUsd: number): void {
    const spent = this.spentThisMonth();
    if (spent + maxCostUsd > this.capUsd) {
      throw new SpendCapReachedError(spent, this.capUsd, maxCostUsd);
    }
  }

  record(model: string, purpose: string, usage: UsageLike): number {
    const costUsd = costOfUsage(model, usage);
    this.store.addSpend({
      month: this.monthKey(),
      at: this.now().toISOString(),
      model,
      purpose,
      costUsd,
    });
    return costUsd;
  }
}
