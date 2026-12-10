import { describe, expect, it } from "vitest";
import { AppState, openDb } from "./db.js";
import { CycleScheduler } from "./scheduler.js";

function setup(everyHours = 8) {
  let now = new Date("2026-12-09T12:00:00Z");
  const runs: string[] = [];
  let release: () => void = () => {};
  const state = new AppState(openDb(":memory:"));
  const scheduler = new CycleScheduler(
    async (after) => {
      runs.push(after);
      await new Promise<void>((r) => (release = r));
    },
    state,
    everyHours,
    () => now,
  );
  return { scheduler, runs, state, advance: (h: number) => (now = new Date(now.getTime() + h * 3_600_000)), release: () => release() };
}

describe("CycleScheduler", () => {
  it("runs at once the first time, fetching posts from the last two hours", async () => {
    const { scheduler, runs, release } = setup();
    const p = scheduler.tick();
    release();
    expect(await p).toBe(true);
    expect(runs).toEqual(["2026-12-09T10:00:00.000Z"]);
  });

  it("waits the full interval before the next run, and survives restarts", async () => {
    const s = setup(8);
    const p = s.scheduler.tick();
    s.release();
    await p;

    s.advance(7.9);
    expect(await s.scheduler.tick()).toBe(false);

    const restarted = new CycleScheduler(async () => {}, s.state, 8, () => new Date("2026-12-09T19:00:00Z"));
    expect(restarted.isDue()).toBe(false);

    s.advance(0.1);
    const p2 = s.scheduler.tick();
    s.release();
    expect(await p2).toBe(true);
    // Fetches from 5 minutes before the previous run started, so nothing slips between runs.
    expect(s.runs[1]).toBe("2026-12-09T11:55:00.000Z");
  });

  it("never runs two cycles at once", async () => {
    const { scheduler, runs, release } = setup();
    const first = scheduler.runNow();
    expect(await scheduler.runNow()).toBe(false);
    expect(scheduler.isRunning()).toBe(true);
    release();
    await first;
    expect(runs).toHaveLength(1);
    expect(scheduler.isRunning()).toBe(false);
  });

  it("always reaches back the full lookback window, even right after a run", async () => {
    let now = new Date("2026-12-10T09:00:00Z");
    const runs: string[] = [];
    const state = new AppState(openDb(":memory:"));
    const s = new CycleScheduler(async (since) => void runs.push(since), state, 3, () => now, 24);
    await s.tick();
    now = new Date("2026-12-10T12:00:00Z");
    await s.tick();
    expect(runs).toEqual(["2026-12-09T09:00:00.000Z", "2026-12-09T12:00:00.000Z"]);
  });
});
