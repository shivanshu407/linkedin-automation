// Polls the bot's local API for one approved action at a time, performs it in a background LinkedIn tab,
// and reports the result. The bot decides what is due (daily caps, spacing, pause); this only executes.

export const DEFAULTS = { apiUrl: "http://127.0.0.1:47615", token: "", enabled: true, dryRun: true };

/** Safety stop for one poll; the bot's daily caps are the real limit. */
const MAX_PER_TICK = 10;

const SIGN_IN_PATH = /linkedin\.com\/(login|checkpoint|authwall|uas\/login)/;
const CHECKPOINT = "CHECKPOINT: LinkedIn wants you to sign in or verify. Open LinkedIn in this Chrome and sort it out.";
// Newest connections first: a recent acceptance shows near the top. Checked instead of their profile, so
// they don't see repeated profile views while we wait.
const CONNECTIONS_URL = "https://www.linkedin.com/mynetwork/invite-connect/connections/";
const COMPOSE_URL = /^https:\/\/www\.linkedin\.com\/messaging\/compose\//;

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
    fetchImpl(s.apiUrl + path, { ...init, headers: {
      authorization: `Bearer ${s.token}`, "content-type": "application/json", "x-office-sender": "1", ...init.headers,
    } });

  async function waitForTab(tabId, timeoutMs) {
    const end = now() + timeoutMs;
    while (now() < end) {
      const tab = await chrome.tabs.get(tabId);
      if (tab.status === "complete") return tab;
      await pause(500);
    }
    return null;
  }

  /**
   * Runs a job in one background tab, always closing it. Comments and connection requests are one page.
   * A DM is three: your connections list (have they accepted?), their profile (1st degree, Message link),
   * then the compose page. Not accepted yet means { waiting: true }, and the bot checks again later.
   */
  async function perform(job, dryRun, config) {
    let tabId;
    let windowId; // set when we had to open our own (minimised) window
    // Keep the API credentials inside the worker. Only the active job tab can ask permission to submit.
    const requestPermit = (msg, sender, reply) => {
      if (msg?.type !== "officePermit" || tabId === undefined || sender.tab?.id !== tabId || sender.frameId !== 0) return false;
      call(config, `/v1/jobs/${job.id}/permit`, {
        method: "POST", headers: { "x-office-claim": job.claim }, signal: AbortSignal.timeout(5000),
      }).then(async (res) => reply(res.ok && (await res.json()).allowed === true)).catch(() => reply(false));
      return true;
    };
    // Chrome can keep running with every window closed; tabs.create then fails with "No current window"
    // (three DMs were lost to this on 2026-12-11). Open a minimised window of our own instead.
    const openTab = async (url) => {
      try {
        return (await chrome.tabs.create({ url, active: false })).id;
      } catch (e) {
        if (!/no current window/i.test(String(e?.message ?? e))) throw e;
        const w = await chrome.windows.create({ url, focused: false, state: "minimized" });
        windowId = w.id;
        return w.tabs[0].id;
      }
    };
    const visit = async (url, payload) => {
      if (tabId === undefined) {
        tabId = await openTab(url);
      } else {
        const before = (await chrome.tabs.get(tabId)).url;
        await chrome.tabs.update(tabId, { url });
        const end = now() + 5_000;
        while (now() < end) {
          const t = await chrome.tabs.get(tabId);
          if (t.status === "loading" || t.url !== before) break;
          await pause(200);
        }
      }
      const loaded = await waitForTab(tabId, 45_000);
      if (!loaded) return { ok: false, error: "The LinkedIn page didn't load within 45 seconds" };
      if (SIGN_IN_PATH.test(loaded.url || "")) return { ok: false, error: CHECKPOINT };
      await chrome.scripting.executeScript({ target: { tabId }, files: ["actions.js"] });
      const [res] = await chrome.scripting.executeScript({
        target: { tabId },
        func: (j, d, office) => globalThis.liActions.run(j, {
          dryRun: d,
          permit: office ? () => chrome.runtime.sendMessage({ type: "officePermit" }) : undefined,
        }),
        args: job.claim ? [payload, dryRun, true] : [payload, dryRun],
      });
      return res?.result ?? { ok: false, error: "The page script returned nothing" };
    };
    // A DM problem before anything is typed (page didn't load, list unreadable, extension hiccup) is retried
    // at the next acceptance check instead of losing the DM. Sign-in/verification pages still fail, so the
    // bot pauses all sending.
    let typing = false;
    const retryLater = (r) => (r.ok || /^CHECKPOINT\b/.test(r.error || "") || typing ? r : { ...r, waiting: true });
    if (job.claim) chrome.runtime.onMessage.addListener(requestPermit);
    try {
      if (job.kind !== "dm") return await visit(job.targetUrl, { kind: job.kind, text: job.text });
      const slug = (/\/in\/([^/?#]+)/.exec(job.targetUrl) || [])[1];
      if (!slug) return { ok: false, error: "BAD_TARGET: not a LinkedIn profile link" };
      const check = await visit(CONNECTIONS_URL, { kind: "connected", slug });
      if (!check.ok) return retryLater(check);
      if (!check.connected) return { ok: false, waiting: true, error: "NOT_CONNECTED: they haven't accepted yet" };
      const prep = await visit(job.targetUrl, { kind: "dm_prepare" });
      if (!prep.ok) return retryLater(prep);
      if (!COMPOSE_URL.test(prep.composeUrl || "")) return { ok: false, error: "BAD_TARGET: unexpected Message link" };
      typing = true;
      return await visit(prep.composeUrl, { kind: "dm", text: job.text });
    } catch (e) {
      const failed = { ok: false, error: `Extension error: ${e?.message ?? e}` };
      return job.kind === "dm" ? retryLater(failed) : failed;
    } finally {
      if (job.claim) chrome.runtime.onMessage.removeListener(requestPermit);
      if (windowId !== undefined) await chrome.windows.remove(windowId).catch(() => {});
      else if (tabId !== undefined) await chrome.tabs.remove(tabId).catch(() => {});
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
        if (outcome === "waiting") continue; // a DM still waiting for acceptance; carry on with the rest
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
      const result = await perform(job, s.dryRun, s);
      const report = { ok: !!result.ok, error: result.error, detail: result.detail, dryRun: s.dryRun && !!result.ok, waiting: !!result.waiting };
      const response = await call(s, `/v1/jobs/${job.id}/result`, {
        method: "POST", body: JSON.stringify(report), headers: job.claim ? { "x-office-claim": job.claim } : {},
      }).catch(() => null);
      if (job.claim && !response?.ok) {
        await setStatus({ state: "Result not recorded. Check the office queue before retrying." });
        return "failed";
      }
      await setStatus({ state: "Waiting", lastJob: { kind: job.kind, ...report, at: now() } });
      return result.ok ? "done" : result.waiting ? "waiting" : "failed";
    }
  }

  return { tick, perform, settings };
}
