import type { AppState } from "./db.js";

const LAST_RUN_KEY = "last_cycle_at";
const LAST_DISCOVERY_KEY = "last_discovery_at";
const HOUR = 3_600_000;
export type SearchTrigger = "manual" | "scheduled" | "discovery";

/**
 * Runs the search cycle every `everyHours`, remembering the last run in the database so restarts
 * don't trigger extra paid searches. Never runs two cycles at once.
 */
export class CycleScheduler {
  private running = false;

  constructor(
    private readonly runCycle: (postedSince: string, trigger: SearchTrigger) => Promise<void>,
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
    return !last || this.now().getTime() - last.getTime() >= this.everyHours * HOUR;
  }

  /**
   * Oldest post time to fetch: 5 minutes before the last run started (a small overlap so nothing slips
   * between runs; repeats are skipped before any paid model), or 2 hours back on the very first run,
   * and never less than `lookbackHours` back.
   */
  postedSince(): string {
    const last = this.lastRun();
    const now = this.now().getTime();
    const sinceLast = last ? last.getTime() - 5 * 60_000 : now - 2 * HOUR;
    return new Date(Math.min(sinceLast, now - this.lookbackHours * HOUR)).toISOString();
  }

  /** Fresh searches have priority. A wider search has its own clock so it never advances the fresh window. */
  async tick(includeDiscovery = false): Promise<boolean> {
    if (this.isDue()) return this.run("scheduled");
    if (!includeDiscovery) return false;
    const last = this.state.get(LAST_DISCOVERY_KEY);
    if (last && this.now().getTime() - Date.parse(last) < 6 * HOUR) return false;
    return this.run("discovery");
  }

  /** Runs now regardless of schedule, unless one is already running. */
  async runNow(): Promise<boolean> {
    return this.run("manual");
  }

  private async run(trigger: SearchTrigger): Promise<boolean> {
    if (this.running) return false;
    this.running = true;
    try {
      const now = this.now();
      const wide = trigger === "discovery";
      const since = wide ? new Date(now.getTime() - 24 * HOUR).toISOString() : this.postedSince();
      this.state.set(wide ? LAST_DISCOVERY_KEY : LAST_RUN_KEY, now.toISOString());
      await this.runCycle(since, trigger);
    } finally {
      this.running = false;
    }
    return true;
  }

  isRunning(): boolean {
    return this.running;
  }
}
