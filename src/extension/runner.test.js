import { describe, expect, it, vi } from "vitest";
import { createRunner } from "../../extension/runner.js";

const job = { id: 3, kind: "comment", targetUrl: "https://www.linkedin.com/posts/x", text: "hello" };

function fakeChrome({ tabUrl = "https://www.linkedin.com/posts/x", result = { ok: true, detail: "comment is showing on the post" }, storage = {}, noWindow = false } = {}) {
  const store = { token: "tok", dryRun: false, ...storage };
  const calls = [];
  let current = tabUrl;
  const chrome = {
    storage: {
      local: {
        get: async (keys) => Object.fromEntries([keys].flat().map((k) => [k, store[k]])),
        set: async (o) => void Object.assign(store, o),
      },
    },
    tabs: {
      create: async (o) => {
        if (noWindow) throw new Error("No current window");
        calls.push(["create", o]);
        current = o.url === job.targetUrl ? tabUrl : o.url;
        return { id: 7 };
      },
      get: async () => ({ id: 7, status: "complete", url: current }),
      update: async (_id, o) => void (calls.push(["go", o.url]), (current = o.url)),
      remove: async (id) => void calls.push(["remove", id]),
    },
    windows: {
      create: async (o) => (calls.push(["window", o]), (current = o.url === job.targetUrl ? tabUrl : o.url), { id: 70, tabs: [{ id: 7 }] }),
      remove: async (id) => void calls.push(["closeWindow", id]),
    },
    scripting: {
      executeScript: async (o) => {
        calls.push(o.files ? ["inject", o.files] : ["run", o.args]);
        return o.files ? [] : [{ result: typeof result === "function" ? result(o.args[0]) : result }];
      },
    },
  };
  return { chrome, calls, store };
}

const response = (status, body, headers = {}) => new Response(body === undefined ? null : JSON.stringify(body), { status, headers });

describe("extension runner", () => {
  it("checks permission through the worker for the claimed office job tab only", async () => {
    const { chrome } = fakeChrome();
    let check;
    const removeListener = vi.fn();
    chrome.runtime = { onMessage: { addListener: (f) => { check = f; }, removeListener } };
    chrome.scripting.executeScript = async ({ files, args }) => {
      if (files) return [];
      expect(args).toEqual([{ kind: job.kind, text: job.text }, false, true]);
      expect(check({ type: "officePermit" }, { tab: { id: 8 }, frameId: 0 }, vi.fn())).toBe(false);
      const permit = await new Promise((reply) => check({ type: "officePermit" }, { tab: { id: 7 }, frameId: 0 }, reply));
      return [{ result: { ok: permit, error: "STOPPED: paused" } }];
    };
    const fetchImpl = vi.fn().mockResolvedValueOnce(response(200, { job: { ...job, claim: "one" } }))
      .mockResolvedValueOnce(response(409, {})).mockResolvedValueOnce(response(200, {}));
    await expect(createRunner({ chrome, fetchImpl }).tick()).resolves.toBe("failed");
    expect(fetchImpl.mock.calls[0][1].headers["x-office-sender"]).toBe("1");
    expect(fetchImpl.mock.calls[1][0]).toMatch(/\/jobs\/3\/permit$/);
    expect(fetchImpl.mock.calls[1][1].headers["x-office-claim"]).toBe("one");
    expect(fetchImpl.mock.calls[2][1].headers["x-office-claim"]).toBe("one");
    expect(removeListener).toHaveBeenCalledWith(check);
  });

  it("does nothing but record the reason when no action is due", async () => {
    const { chrome, calls, store } = fakeChrome();
    const fetchImpl = vi.fn().mockResolvedValue(response(204, undefined, { "x-blocked-reason": "spacing" }));
    await expect(createRunner({ chrome, fetchImpl }).tick()).resolves.toBe("idle");
    expect(calls).toEqual([]);
    expect(store.status.state).toBe("Waiting (spacing)");
    expect(fetchImpl.mock.calls[0][1].headers.authorization).toBe("Bearer tok");
  });

  it("performs a due action in a background tab, reports the result, and closes the tab", async () => {
    const { chrome, calls } = fakeChrome();
    const fetchImpl = vi.fn().mockResolvedValueOnce(response(200, { job })).mockResolvedValueOnce(response(200, {})).mockResolvedValue(response(204));
    await expect(createRunner({ chrome, fetchImpl }).tick()).resolves.toBe("done");
    expect(calls).toEqual([
      ["create", { url: job.targetUrl, active: false }],
      ["inject", ["actions.js"]],
      ["run", [{ kind: "comment", text: "hello" }, false]],
      ["remove", 7],
    ]);
    const [url, init] = fetchImpl.mock.calls[1];
    expect(url).toBe("http://127.0.0.1:47615/v1/jobs/3/result");
    expect(JSON.parse(init.body)).toEqual({ ok: true, detail: "comment is showing on the post", dryRun: false, waiting: false });
  });

  it("marks a successful dry run as a dry run, so the bot doesn't count it as sent", async () => {
    const { chrome, calls } = fakeChrome({ storage: { dryRun: true }, result: { ok: true, detail: "found it" } });
    const fetchImpl = vi.fn().mockResolvedValueOnce(response(200, { job })).mockResolvedValueOnce(response(200, {})).mockResolvedValue(response(204));
    await createRunner({ chrome, fetchImpl }).tick();
    expect(calls[2]).toEqual(["run", [{ kind: "comment", text: "hello" }, true]]);
    expect(JSON.parse(fetchImpl.mock.calls[1][1].body)).toMatchObject({ ok: true, dryRun: true });
  });

  it("reports CHECKPOINT without touching the page when LinkedIn redirects to sign-in", async () => {
    const { chrome, calls } = fakeChrome({ tabUrl: "https://www.linkedin.com/checkpoint/lg/login" });
    const fetchImpl = vi.fn().mockResolvedValueOnce(response(200, { job })).mockResolvedValueOnce(response(200, {}));
    await expect(createRunner({ chrome, fetchImpl }).tick()).resolves.toBe("failed");
    expect(calls.map((c) => c[0])).toEqual(["create", "remove"]);
    expect(JSON.parse(fetchImpl.mock.calls[1][1].body).error).toMatch(/^CHECKPOINT/);
  });

  it("performs every due action in one poll, back to back", async () => {
    const { chrome, calls } = fakeChrome();
    const job2 = { ...job, id: 4, targetUrl: "https://www.linkedin.com/posts/y" };
    const fetchImpl = vi
      .fn()
      .mockResolvedValueOnce(response(200, { job }))
      .mockResolvedValueOnce(response(200, {}))
      .mockResolvedValueOnce(response(200, { job: job2 }))
      .mockResolvedValueOnce(response(200, {}))
      .mockResolvedValue(response(204));
    await expect(createRunner({ chrome, fetchImpl }).tick()).resolves.toBe("done");
    expect(calls.filter((c) => c[0] === "create").map((c) => c[1].url)).toEqual([job.targetUrl, job2.targetUrl]);
  });

  it("stops after a failure so the bot can react before the next action", async () => {
    const { chrome } = fakeChrome({ result: { ok: false, error: "NO_SUBMIT: x" } });
    const fetchImpl = vi.fn().mockResolvedValueOnce(response(200, { job })).mockResolvedValue(response(200, {}));
    await expect(createRunner({ chrome, fetchImpl }).tick()).resolves.toBe("failed");
    expect(fetchImpl).toHaveBeenCalledTimes(2);
  });

  it("stays quiet when turned off, and says so when the bot isn't running", async () => {
    const off = fakeChrome({ storage: { enabled: false } });
    const fetchOff = vi.fn();
    await expect(createRunner({ chrome: off.chrome, fetchImpl: fetchOff }).tick()).resolves.toBe("off");
    expect(fetchOff).not.toHaveBeenCalled();

    const down = fakeChrome();
    const fetchDown = vi.fn().mockRejectedValue(new TypeError("fetch failed"));
    await expect(createRunner({ chrome: down.chrome, fetchImpl: fetchDown }).tick()).resolves.toBe("offline");
    expect(down.store.status.state).toBe("Bot not running on this laptop");
  });

  it("uses the token from config.local.json when none is saved, and starts in dry run", async () => {
    const { chrome } = fakeChrome({ storage: { token: undefined, dryRun: undefined } });
    const s = await createRunner({ chrome, loadDefaults: async () => ({ token: "from-file" }) }).settings();
    expect(s).toMatchObject({ token: "from-file", dryRun: true, enabled: true });
  });

  it("sends a DM in three steps once they've accepted: connections list, profile, compose page", async () => {
    const dmJob = { id: 9, kind: "dm", targetUrl: "https://www.linkedin.com/in/dee/", text: "Hi Dee" };
    const compose = "https://www.linkedin.com/messaging/compose/?recipient=abc";
    const { chrome, calls } = fakeChrome({
      result: (p) =>
        p.kind === "connected" ? { ok: true, connected: true } : p.kind === "dm_prepare" ? { ok: true, composeUrl: compose } : { ok: true, detail: "message is in the conversation" },
    });
    const fetchImpl = vi.fn().mockResolvedValueOnce(response(200, { job: dmJob })).mockResolvedValueOnce(response(200, {})).mockResolvedValue(response(204));
    await expect(createRunner({ chrome, fetchImpl, pause: async () => {} }).tick()).resolves.toBe("done");
    expect(calls.filter((c) => c[0] === "create" || c[0] === "go")).toEqual([
      ["create", { url: "https://www.linkedin.com/mynetwork/invite-connect/connections/", active: false }],
      ["go", "https://www.linkedin.com/in/dee/"],
      ["go", compose],
    ]);
    expect(calls.filter((c) => c[0] === "run").map((c) => c[1][0])).toEqual([
      { kind: "connected", slug: "dee" },
      { kind: "dm_prepare" },
      { kind: "dm", text: "Hi Dee" },
    ]);
    expect(calls.at(-1)).toEqual(["remove", 7]);
  });

  it("reports a DM as waiting, without opening their profile, until they accept, then carries on", async () => {
    const dmJob = { id: 9, kind: "dm", targetUrl: "https://www.linkedin.com/in/dee/", text: "Hi Dee" };
    const { chrome, calls } = fakeChrome({ result: (p) => (p.kind === "connected" ? { ok: true, connected: false } : { ok: true, detail: "x" }) });
    const fetchImpl = vi
      .fn()
      .mockResolvedValueOnce(response(200, { job: dmJob }))
      .mockResolvedValueOnce(response(200, {}))
      .mockResolvedValueOnce(response(200, { job }))
      .mockResolvedValueOnce(response(200, {}))
      .mockResolvedValue(response(204));
    await expect(createRunner({ chrome, fetchImpl, pause: async () => {} }).tick()).resolves.toBe("done");
    expect(JSON.parse(fetchImpl.mock.calls[1][1].body)).toMatchObject({ ok: false, waiting: true, error: "NOT_CONNECTED: they haven't accepted yet" });
    expect(calls.some((c) => c[0] === "go")).toBe(false);
    expect(calls.filter((c) => c[0] === "create").map((c) => c[1].url)).toContain(job.targetUrl);
  });

  it("refuses to follow a Message link that isn't LinkedIn's compose page", async () => {
    const dmJob = { id: 9, kind: "dm", targetUrl: "https://www.linkedin.com/in/dee/", text: "Hi Dee" };
    const { chrome } = fakeChrome({
      result: (p) => (p.kind === "connected" ? { ok: true, connected: true } : { ok: true, composeUrl: "https://evil.example/compose" }),
    });
    const fetchImpl = vi.fn().mockResolvedValueOnce(response(200, { job: dmJob })).mockResolvedValue(response(200, {}));
    await createRunner({ chrome, fetchImpl, pause: async () => {} }).tick();
    expect(JSON.parse(fetchImpl.mock.calls[1][1].body).error).toMatch(/^BAD_TARGET/);
  });

  it("opens its own minimised window when Chrome has no window open, and closes it afterwards", async () => {
    const { chrome, calls } = fakeChrome({ noWindow: true });
    const fetchImpl = vi.fn().mockResolvedValueOnce(response(200, { job })).mockResolvedValueOnce(response(200, {})).mockResolvedValue(response(204));
    await expect(createRunner({ chrome, fetchImpl, pause: async () => {} }).tick()).resolves.toBe("done");
    expect(calls[0]).toEqual(["window", { url: job.targetUrl, focused: false, state: "minimized" }]);
    expect(JSON.parse(fetchImpl.mock.calls[1][1].body)).toMatchObject({ ok: true });
    expect(calls.at(-1)).toEqual(["closeWindow", 70]);
    expect(calls.some((c) => c[0] === "remove")).toBe(false);
  });

  it("retries a DM later instead of losing it when something breaks before the message is typed", async () => {
    const dmJob = { id: 9, kind: "dm", targetUrl: "https://www.linkedin.com/in/dee/", text: "Hi Dee" };
    const { chrome } = fakeChrome({ result: (p) => (p.kind === "connected" ? { ok: false, error: "The page script returned nothing" } : { ok: true }) });
    chrome.tabs.create = async () => { throw new Error("Tabs cannot be edited right now"); };
    // A waiting DM lets the runner carry on to the next job; 204 means there is none.
    const fetchImpl = vi.fn().mockResolvedValueOnce(response(200, { job: dmJob })).mockResolvedValueOnce(response(200, {})).mockResolvedValue(response(204));
    await createRunner({ chrome, fetchImpl, pause: async () => {} }).tick();
    expect(JSON.parse(fetchImpl.mock.calls[1][1].body)).toMatchObject({ ok: false, waiting: true, error: "Extension error: Tabs cannot be edited right now" });
  });

  it("still fails a DM when sending itself goes wrong or LinkedIn asks to sign in", async () => {
    const dmJob = { id: 9, kind: "dm", targetUrl: "https://www.linkedin.com/in/dee/", text: "Hi Dee" };
    const compose = "https://www.linkedin.com/messaging/compose/?recipient=abc";
    const sending = fakeChrome({
      result: (p) => (p.kind === "connected" ? { ok: true, connected: true } : p.kind === "dm_prepare" ? { ok: true, composeUrl: compose } : { ok: false, error: "UNCONFIRMED: x" }),
    });
    const f1 = vi.fn().mockResolvedValueOnce(response(200, { job: dmJob })).mockResolvedValue(response(200, {}));
    await createRunner({ chrome: sending.chrome, fetchImpl: f1, pause: async () => {} }).tick();
    expect(JSON.parse(f1.mock.calls[1][1].body).waiting).toBeFalsy();

    const signIn = fakeChrome({ tabUrl: "https://www.linkedin.com/checkpoint/lg/login" });
    signIn.chrome.tabs.get = async () => ({ id: 7, status: "complete", url: "https://www.linkedin.com/checkpoint/lg/login" });
    const f2 = vi.fn().mockResolvedValueOnce(response(200, { job: dmJob })).mockResolvedValue(response(200, {}));
    await createRunner({ chrome: signIn.chrome, fetchImpl: f2, pause: async () => {} }).tick();
    expect(JSON.parse(f2.mock.calls[1][1].body)).toMatchObject({ ok: false, error: expect.stringMatching(/^CHECKPOINT/) });
    expect(JSON.parse(f2.mock.calls[1][1].body).waiting).toBeFalsy();
  });
});
