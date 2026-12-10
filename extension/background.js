import { createRunner } from "./runner.js";

// config.local.json is written by `npm run sender:setup` (not committed): the bot's address and token.
async function loadDefaults() {
  try {
    const res = await fetch(chrome.runtime.getURL("config.local.json"));
    return res.ok ? await res.json() : {};
  } catch {
    return {};
  }
}

const runner = createRunner({ chrome, loadDefaults });
const schedule = () => chrome.alarms.create("poll", { periodInMinutes: 1 });

chrome.runtime.onInstalled.addListener(schedule);
chrome.runtime.onStartup.addListener(schedule);
chrome.alarms.onAlarm.addListener((alarm) => {
  if (alarm.name === "poll") void runner.tick();
});
chrome.runtime.onMessage.addListener((msg, _sender, reply) => {
  if (msg?.type !== "checkNow") return false;
  runner.tick().then(reply, (e) => reply(`error: ${e?.message ?? e}`));
  return true;
});
