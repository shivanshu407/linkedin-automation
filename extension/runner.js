// Polls the bot's local API for one approved action at a time, performs it in a background LinkedIn tab,
// and reports the result. The bot decides what is due (daily caps, spacing, pause); this only executes.

export const DEFAULTS = { apiUrl: "http://127.0.0.1:47615", token: "", enabled: true, dryRun: true };

/** Safety stop for one poll; the bot's daily caps are the real limit. */
const MAX_PER_TICK = 10;

const SIGN_IN_PATH = /linkedin\.com\/(login|checkpoint|authwall|uas\/login)/;

export function createRunner({ chrome, fetchImpl = (...a) => fetch(...a), now = () => Date.now(), loadDefaults = async () => ({}), pause = (ms) => new Promise((r) => setTimeout(r, ms)) }) {
  let busy = false;

  async function settings() {
    const stored = await chrome.storage.local.get(["apiUrl", "token", "enabled", "dryRun"]);
    const defined = Object.fromEntries(Object.entries(stored).filter(([, v]) => v !== undefined && v !== ""));
    return { ...DEFAULTS, ...(await loadDefaults()), ...defined };
  }

  async function setStatus(patch) {
    const { status = {} } = await chrome.storage.local.get("status");
    await chrome.storage.local.set({ status: { ...status, ...patch, lastCheck: now() } });
  }

  const call = (s, path, init = {}) =>
    fetchImpl(s.apiUrl + path, { ...init, headers: { authorization: `Bearer ${s.token}`, "content-type": "application/json" } });

  async function waitForTab(tabId, timeoutMs) {
    const end = now() + timeoutMs;
    while (now() < end) {
      const tab = await chrome.tabs.get(tabId);
      if (tab.status === "complete") return tab;
      await pause(500);
    }
    return null;
  }

  /** Opens the target in a background tab, runs the page action, always closes the tab. */
  async function perform(job, dryRun) {
    let tabId;
    try {
      const tab = await chrome.tabs.create({ url: job.targetUrl, active: false });
      tabId = tab.id;
      const loaded = await waitForTab(tabId, 45_000);
      if (!loaded) return { ok: false, error: "The LinkedIn page didn't load within 45 seconds" };
      if (SIGN_IN_PATH.test(loaded.url || "")) {
        return { ok: false, error: "CHECKPOINT: LinkedIn wants you to sign in or verify. Open LinkedIn in this Chrome and sort it out." };
      }
      await chrome.scripting.executeScript({ target: { tabId }, files: ["actions.js"] });
      const [res] = await chrome.scripting.executeScript({
        target: { tabId },
        func: (j, d) => globalThis.liActions.run(j, { dryRun: d }),
        args: [{ kind: job.kind, text: job.text }, dryRun],
      });
      return res?.result ?? { ok: false, error: "The page script returned nothing" };
    } catch (e) {
      return { ok: false, error: `Extension error: ${e?.message ?? e}` };
    } finally {
      if (tabId !== undefined) await chrome.tabs.remove(tabId).catch(() => {});
    }
  }

  /**
   * One poll: performs every action that is due, one after another (the bot decides what is due).
   * Returns the last job's outcome (done | failed), or why nothing ran: off | no-token | offline | unauthorised | idle | busy.
   */
  async function tick() {
    if (busy) return "busy";
    busy = true;
    try {
      let last;
      for (let i = 0; i < MAX_PER_TICK; i++) {
        const outcome = await step();
        if (outcome !== "done" && outcome !== "failed") return last ?? outcome;
        last = outcome;
        if (outcome === "failed") return last; // let the bot react (e.g. pause) before the next action
      }
      return last;
    } finally {
      busy = false;
    }
  }

  async function step() {
    {
      const s = await settings();
      if (!s.enabled) return (await setStatus({ state: "Turned off" }), "off");
      if (!s.token) return (await setStatus({ state: "No token set" }), "no-token");
      let res;
      try {
        res = await call(s, "/v1/jobs/next");
      } catch {
        return (await setStatus({ state: "Bot not running on this laptop" }), "offline");
      }
      if (res.status === 401) return (await setStatus({ state: "Token rejected by the bot" }), "unauthorised");
      if (res.status === 204) return (await setStatus({ state: `Waiting (${res.headers.get("x-blocked-reason") || "nothing due"})` }), "idle");
      if (!res.ok) return (await setStatus({ state: `Bot error ${res.status}` }), "offline");

      const { job } = await res.json();
      await setStatus({ state: `Working: ${job.kind}${s.dryRun ? " (dry run)" : ""}` });
      const result = await perform(job, s.dryRun);
      const report = { ok: !!result.ok, error: result.error, detail: result.detail, dryRun: s.dryRun && !!result.ok };
      await call(s, `/v1/jobs/${job.id}/result`, { method: "POST", body: JSON.stringify(report) }).catch(() => {});
      await setStatus({ state: "Waiting", lastJob: { kind: job.kind, ...report, at: now() } });
      return result.ok ? "done" : "failed";
    }
  }

  return { tick, perform, settings };
}
