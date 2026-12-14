// @vitest-environment jsdom
import { readFileSync } from "node:fs";
import { afterEach, describe, expect, it, vi } from "vitest";

const page = readFileSync("src/office/dashboard.html", "utf8");
const state = {
  mode: "live", running: false, browser: true, sender: true, telegram: true, hold: "", issue: "",
  completed: 35, target: 500, attempts: 37, unique: 871, leads: 3, prospects: 5, queued: 2,
  backlog: 4, pending: 1, spent: 1.43, weeklySpend: 1.20, cap: 160, backup: "14 Dec 2026", held: [],
  stats: [{ category: "original", searches: 400, posts: 80, approved: 2 }],
};
const reply = (overrides: Record<string, unknown> = {}) => ({ ok: true, json: async () => ({ ...state, ...overrides }) });
const element = (id: string) => document.getElementById(id)!;
const button = (id: string) => element(id) as HTMLButtonElement;
const flush = () => vi.advanceTimersByTimeAsync(0);

async function mount(overrides: Record<string, unknown> = {}) {
  vi.useFakeTimers();
  vi.setSystemTime(new Date("2026-12-14T08:00:00Z"));
  const api = vi.fn().mockResolvedValue(reply(overrides));
  vi.stubGlobal("fetch", api);
  document.documentElement.innerHTML = page;
  window.eval(document.querySelector("script")!.textContent!);
  await flush();
  return api;
}

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

describe("Office dashboard", () => {
  it("shows pilot samples as text with links only to LinkedIn posts", async () => {
    const url = "https://www.linkedin.com/feed/update/urn:li:activity:12345678901234/";
    await mount({mode:"pilot",samples:[
      {author:"Sam",url,excerpt:"Our team needs a CRM."},
      {author:"<b>Demo</b>",url:"javascript:alert(1)",excerpt:"<img src=x>"},
    ]});
    expect(element("examples").hidden).toBe(false);
    expect(element("samples").querySelectorAll("a[href]")).toHaveLength(1);
    expect(element("samples").querySelector("a")?.href).toBe(url);
    expect(element("samples").querySelector("img,b")).toBeNull();
  });
  it("distinguishes pilot mode and an unavailable browser from running discovery", async () => {
    const api = await mount({ mode: "pilot", browser: false, running: true, stats: [] });
    expect(api).toHaveBeenCalledWith("/status", expect.objectContaining({
      method: "GET", headers: expect.objectContaining({ "X-Office-Control": "1" }),
    }));
    expect(element("state").textContent).toBe("Waiting for Chrome");
    expect(element("setup").hidden).toBe(false);
    expect(element("empty").hidden).toBe(false);
    expect(element("sender").textContent).toBe("Off in pilot");
    expect(element("budget").hidden).toBe(true);
  });

  it("starts and stops once per click and reflects the server's actual state", async () => {
    const api = await mount();
    expect(element("spent").textContent).toBe("$1.43 / $160.00");
    expect(element("stats").textContent).toContain("Original");
    expect(element("completed").textContent).toBe("35 / 500");
    expect(button("stop").disabled).toBe(true);
    api.mockResolvedValueOnce(reply({ running: true }));
    button("start").click();
    button("start").click();
    await flush();
    expect(element("state").textContent).toBe("Running");
    button("stop").click();
    await flush();
    expect(api.mock.calls.map(([path]) => path)).toEqual(["/status", "/start", "/stop"]);
    for (const [, request] of api.mock.calls.slice(1)) {
      expect(request.method).toBe("POST");
      expect(request.headers["X-Office-Control"]).toBe("1");
    }
    expect(element("state").textContent).toBe("Stopped");
    expect(button("start").disabled).toBe(false);
  });

  it("ignores a late status response after Stop", async () => {
    const api = await mount({ running: true });
    let finish!: () => void;
    api.mockReturnValueOnce(new Promise(resolve => { finish = () => resolve(reply({ running: true })); }));
    await vi.advanceTimersByTimeAsync(5000);
    api.mockResolvedValueOnce(reply());
    button("stop").click();
    await flush();
    finish();
    await flush();
    expect(element("state").textContent).toBe("Stopped");
  });

  it("compares approval rates by search volume and shows weekly spend even with no approvals", async () => {
    const api = await mount();
    expect(element("stats").querySelector(".rate")?.textContent).toBe("0.50");
    expect(element("weekly").textContent).toContain("$0.60 per approved lead");
    api.mockResolvedValueOnce(reply({ stats: [{ category: "problem", searches: 6, posts: 3, approved: 0 }] }));
    await vi.advanceTimersByTimeAsync(5000);
    expect(element("weekly").textContent).toBe("$1.20 spent on Claude · No approvals yet");
  });

  it("never claims an unconfirmed Stop succeeded and recovers after an outage", async () => {
    const api = await mount({ running: true });
    api.mockResolvedValueOnce({ ok: false, status: 403 });
    button("stop").click();
    await flush();
    expect(api).toHaveBeenCalledTimes(2);
    expect(element("state").textContent).toBe("Status unknown");
    expect(element("offline").hidden).toBe(false);
    expect(button("start").disabled).toBe(true);
    await vi.advanceTimersByTimeAsync(5000);
    expect(element("state").textContent).toBe("Running");
    expect(element("offline").hidden).toBe(true);
  });

  it("renews the status cookie after a restart and shows the Telegram startup pause", async () => {
    const api = await mount();
    api.mockResolvedValueOnce({ ok: false, status: 403 }).mockResolvedValueOnce({ ok: true })
      .mockResolvedValueOnce(reply({ running: true, telegram: false }));
    await vi.advanceTimersByTimeAsync(5000);
    expect(api.mock.calls.map(([path]) => path)).toEqual(["/status", "/status", "/", "/status"]);
    expect(element("state").textContent).toBe("Waiting for Telegram");
    expect(button("stop").disabled).toBe(false);
  });

  it.each(["sent", "retry", "cancel"])("asks for confirmation before resolving an action as %s", async decision => {
    const api = await mount({
      hold: "Check LinkedIn", held: [
        { id: 17, kind: "dm", targetUrl: "https://www.linkedin.com/in/example/" },
        { id: 18, kind: "<img>", targetUrl: "https://linkedin.com.example.org/in/example/" },
      ],
    });
    expect(element("state").textContent).toBe("On hold");
    expect(element("jobs").querySelectorAll("a")).toHaveLength(1);
    expect(element("jobs").querySelector("img")).toBeNull();
    const confirm = vi.fn().mockReturnValueOnce(false).mockReturnValueOnce(true);
    vi.stubGlobal("confirm", confirm);
    const action = element("jobs").querySelectorAll("button")[["sent", "retry", "cancel"].indexOf(decision)]!;
    action.click();
    expect(api).toHaveBeenCalledTimes(1);
    api.mockResolvedValueOnce(reply());
    action.click();
    await flush();
    expect(confirm).toHaveBeenCalledTimes(2);
    expect(api).toHaveBeenLastCalledWith("/resolve", expect.objectContaining({
      method: "POST", body: JSON.stringify({ id: 17, decision }),
    }));
    expect(element("review").hidden).toBe(true);
  });
});
