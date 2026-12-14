import { readResults } from "./read.js";

const base = "http://127.0.0.1:47616/discovery/";
let busy = false;
const sleep = ms => new Promise(resolve => setTimeout(resolve,ms));

async function request(key, route, data) {
  const res = await fetch(base+route, {
    headers: {Authorization:"Bearer "+key, "Content-Type":"application/json"},
    method: data ? "POST" : "GET", body: data ? JSON.stringify(data) : undefined,
    signal: AbortSignal.timeout(10000), redirect:"error",
  });
  if (!res.ok) throw new Error("Office controller unavailable");
  return res.json();
}

async function search(key, job) {
  const page = new URL("https://www.linkedin.com/search/results/content/");
  page.searchParams.set("keywords",job.query);
  page.searchParams.set("sortBy",JSON.stringify(job.wide ? "relevance" : "date_posted"));
  if (Date.now() - Date.parse(job.since) <= 86460000) page.searchParams.set("datePosted",JSON.stringify("past-24h"));
  else page.searchParams.set("datePosted",JSON.stringify("past-week"));
  const {searchTab} = await chrome.storage.session.get("searchTab");
  const previous = searchTab ? await chrome.tabs.get(searchTab).catch(() => null) : null;
  if (previous && /^https:\/\/www\.linkedin\.com\/(login|checkpoint|authwall|uas\/login)/.test(previous.url)) {
    await chrome.storage.session.remove("searchTab");
    return {status:"verification"};
  }
  if (!(await request(key,"check")).running) return {status:"unavailable"};
  // Only reuse our own results tab, never a tab the operator has navigated elsewhere.
  const tab = previous?.url?.startsWith("https://www.linkedin.com/search/results/content/")
    ? await chrome.tabs.update(previous.id,{url:page.href})
    : await chrome.tabs.create({url:page.href,active:false});
  await chrome.storage.session.set({searchTab:tab.id});
  const deadline = Date.now()+25000;
  while (Date.now()<deadline) {
    await sleep(250);
    const loaded = await chrome.tabs.get(tab.id);
    if (loaded.status !== "complete" || !loaded.url) continue;
    const url = new URL(loaded.url);
    if (url.origin !== page.origin || !url.pathname.startsWith("/search/results/content/")) {
      await chrome.storage.session.remove("searchTab");
      return {status:"verification"};
    }
    if (url.searchParams.get("keywords") !== job.query) continue;
    const [result] = await chrome.scripting.executeScript({
      target:{tabId:tab.id},func:readResults,args:[job.query],
    });
    return result?.result ?? {status:"incomplete"};
  }
  return {status:"incomplete"};
}

async function tick() {
  if (busy) return;
  busy = true;
  try {
    const {key} = await chrome.storage.local.get("key");
    if (!key) return;
    const end = Date.now()+60000;
    while (Date.now()<end) {
      const {job,running,waitMs} = await request(key,"next",{});
      if (!running) return;
      if (!job) {
        await sleep(waitMs);
        continue;
      }
      const result = await search(key,job).catch(() => ({status:"unavailable"}));
      await request(key,job.id,result);
      if (result.status !== "ok") return;
    }
  } catch {
    // Offline or stopped. Unreported work stays pending in SQLite.
  } finally {
    busy=false;
  }
}

function schedule() {
  chrome.alarms.create("discovery",{periodInMinutes:0.5});
  void tick();
}
chrome.runtime.onStartup.addListener(schedule);
chrome.runtime.onInstalled.addListener(schedule);
chrome.alarms.onAlarm.addListener(alarm => { if (alarm.name === "discovery") void tick(); });
chrome.runtime.onMessage.addListener(message => { if (message === "connected") { schedule(); return Promise.resolve(true); } });
