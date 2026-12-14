import { describe, expect, it } from "vitest";
import { AppState, openDb } from "./db.js";
import { CycleScheduler } from "./scheduler.js";

function setup(everyHours = 8) {
  let now = new Date("2026-12-09T12:00:00Z");
  const runs: string[] = [];
  const triggers: string[] = [];
  let release: () => void = () => {};
  const state = new AppState(openDb(":memory:"));
  const scheduler = new CycleScheduler(
    async (after, trigger) => {
      runs.push(after);
      triggers.push(trigger);
      await new Promise<void>((r) => (release = r));
    },
    state,
    everyHours,
    () => now,
  );
  return { scheduler, runs, triggers, state, advance: (h: number) => (now = new Date(now.getTime() + h * 3_600_000)), release: () => release() };
}

describe("CycleScheduler", () => {
  it("identifies manual searches separately from scheduled ones", async () => {
    const s = setup();
    const first = s.scheduler.tick();
    s.release();
    await first;
    const manual = s.scheduler.runNow();
    s.release();
    await manual;
    expect(s.triggers).toEqual(["scheduled", "manual"]);
  });

  it("checks the past day every six hours without delaying the fresh search or overlapping it", async () => {
    const s = setup(0.5);
    const first = s.scheduler.tick(true);
    expect(await s.scheduler.tick(true)).toBe(false);
    s.release();
    await first;
    s.advance(0.25);
    const wide = s.scheduler.tick(true);
    expect(s.scheduler.isRunning()).toBe(true);
    expect(await s.scheduler.runNow()).toBe(false);
    s.release();
    await wide;
    expect(s.runs[1]).toBe("2026-12-08T12:15:00.000Z");
    expect(await s.scheduler.tick(true)).toBe(false);
    s.advance(0.25);
    const fresh = s.scheduler.tick(true);
    s.release();
    await fresh;
    expect(s.runs[2]).toBe("2026-12-09T11:55:00.000Z");
    expect(s.triggers).toEqual(["scheduled", "discovery", "scheduled"]);
    const restarted = new CycleScheduler(async () => {}, s.state, 10, () => new Date("2026-12-09T18:14:00Z"));
    expect(await restarted.tick(true)).toBe(false);
    const later = new CycleScheduler(async () => {}, s.state, 10, () => new Date("2026-12-09T18:15:00Z"));
    expect(await later.tick(true)).toBe(true);
  });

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
