import type { AppState } from "./db.js";

const LAST_RUN_KEY = "last_cycle_at";

/**
 * Runs the search cycle every `everyHours`, remembering the last run in the database so restarts
 * don't trigger extra paid searches. Never runs two cycles at once.
 */
export class CycleScheduler {
  private running = false;

  constructor(
    private readonly runCycle: (postedSince: string) => Promise<void>,
    private readonly state: AppState,
    private readonly everyHours: number,
    private readonly now: () => Date = () => new Date(),
    /** Each search reaches at least this far back, even if the last run was more recent. */
    private readonly lookbackHours = 0,
  ) {}

  lastRun(): Date | undefined {
    const v = this.state.get(LAST_RUN_KEY);
    return v ? new Date(v) : undefined;
  }

  isDue(): boolean {
    const last = this.lastRun();
    return !last || this.now().getTime() - last.getTime() >= this.everyHours * 3_600_000;
  }

  /**
   * Oldest post time to fetch: 5 minutes before the last run started (a small overlap so nothing slips
   * between runs; repeats are skipped before any paid model), or 2 hours back on the very first run,
   * and never less than `lookbackHours` back.
   */
  postedSince(): string {
    const last = this.lastRun();
    const now = this.now().getTime();
    const sinceLast = last ? last.getTime() - 5 * 60_000 : now - 2 * 3_600_000;
    return new Date(Math.min(sinceLast, now - this.lookbackHours * 3_600_000)).toISOString();
  }

  /** Runs now if due. Returns whether a cycle ran. */
  async tick(): Promise<boolean> {
    if (!this.isDue()) return false;
    return this.runNow();
  }

  /** Runs now regardless of schedule, unless one is already running. */
  async runNow(): Promise<boolean> {
    if (this.running) return false;
    this.running = true;
    const since = this.postedSince();
    this.state.set(LAST_RUN_KEY, this.now().toISOString());
    try {
      await this.runCycle(since);
    } finally {
      this.running = false;
    }
    return true;
  }

  isRunning(): boolean {
    return this.running;
  }
}
