import { DEFAULTS } from "./runner.js";

const $ = (id) => document.getElementById(id);
const ago = (t) => (t ? `${Math.round((Date.now() - t) / 1000)}s ago` : "never");

async function render() {
  const s = await chrome.storage.local.get(["enabled", "dryRun", "apiUrl", "token", "status"]);
  $("enabled").checked = s.enabled ?? DEFAULTS.enabled;
  $("dryRun").checked = s.dryRun ?? DEFAULTS.dryRun;
  $("apiUrl").value = s.apiUrl ?? "";
  $("apiUrl").placeholder = DEFAULTS.apiUrl;
  $("token").value = s.token ?? "";
  const st = s.status ?? {};
  const last = st.lastJob
    ? `\nLast: ${st.lastJob.kind} ${st.lastJob.ok ? (st.lastJob.dryRun ? "dry run OK" : "sent") : st.lastJob.waiting ? "waiting for them to accept" : "failed"}` +
      `${st.lastJob.detail ? ` (${st.lastJob.detail})` : ""}${st.lastJob.error ? `\n${st.lastJob.error}` : ""}`
    : "";
  $("status").textContent = `${st.state ?? "Not checked yet"}\nChecked ${ago(st.lastCheck)}${last}`;
}

$("enabled").addEventListener("change", (e) => chrome.storage.local.set({ enabled: e.target.checked }).then(render));
$("dryRun").addEventListener("change", (e) => chrome.storage.local.set({ dryRun: e.target.checked }).then(render));
$("save").addEventListener("click", () =>
  chrome.storage.local.set({ apiUrl: $("apiUrl").value.trim(), token: $("token").value.trim() }).then(render),
);
$("check").addEventListener("click", async () => {
  $("status").textContent = "Checking…";
  await chrome.runtime.sendMessage({ type: "checkNow" });
  await render();
});
chrome.storage.onChanged.addListener(render);
render();
