import { setTimeout as sleep } from "node:timers/promises";
import { createApp } from "../app.js";
import { loadTelegramConfig } from "../config.js";
import { AppState } from "../db.js";
import { ApifyClient, ApifyPostSource } from "../leads/apify.js";
import { loadSearchConfig } from "../leads/searches.js";
import { CycleScheduler } from "../scheduler.js";
import { handleProfileCommand } from "../sender/refresh.js";
import { createSendApi } from "../sending/api.js";
import { SendQueue } from "../sending/queue.js";
import { TelegramApi } from "./api.js";
import { LeadBot } from "./bot.js";
import { runSearch, searchStatus } from "./search.js";

// One process: polls Telegram for taps and runs the search cycle on schedule.
// Long polling means no domain, HTTPS or open port is needed.
const { db, deps, senders, store } = createApp();
const tgCfg = loadTelegramConfig();
const search = loadSearchConfig();
const apifyToken = process.env.APIFY_TOKEN?.trim();
if (!apifyToken) throw new Error("APIFY_TOKEN is not set in .env");

const api = new TelegramApi(tgCfg.botToken);
const source = new ApifyPostSource(apifyToken);

let bot: LeadBot;
const state = new AppState(db);
const scheduler = new CycleScheduler(
  async (postedSince, trigger) => {
    console.log(`cycle starting (${trigger}, posts since ${postedSince})`);
    await runSearch({ source, store, deps, sink: bot, search, postedSince }, state, trigger);
  },
  state,
  search.everyHours,
  undefined,
  search.lookbackHours,
);

const apify = new ApifyClient(apifyToken);
// The Chrome sender is optional: without SENDER_API_TOKEN, Approve only sends copy-paste text.
const senderToken = process.env.SENDER_API_TOKEN?.trim();
const sendQueue = senderToken ? new SendQueue(db, state) : undefined;
bot = new LeadBot(
  api,
  store,
  deps,
  tgCfg.ownerChatId,
  async () => {
    if (scheduler.isRunning()) return "A search is already running.";
    void scheduler.runNow().catch((err) => console.error("manual cycle failed:", err));
    return "🔎 Searching LinkedIn now. Leads will arrive here, then a summary.";
  },
  (link) => handleProfileCommand(link, { apify, deps, senders, notify: (t) => bot.notify(t) }),
  sendQueue,
  () => searchStatus(state, scheduler.isRunning()),
);

if (sendQueue && senderToken) {
  const port = Number(process.env.SENDER_API_PORT ?? 47615);
  createSendApi({ queue: sendQueue, token: senderToken, onResult: (job, info) => bot.sendResult(job, info) }).listen(port, "127.0.0.1", () =>
    console.log(`Chrome sender API on http://127.0.0.1:${port} (${sendQueue.isPaused() ? "paused" : "active"})`),
  );
}

let stopping = false;
process.on("SIGINT", () => (stopping = true));
process.on("SIGTERM", () => (stopping = true));

// Schedule loop: checks once a minute whether a cycle is due.
void (async () => {
  while (!stopping) {
    try {
      await scheduler.tick(search.sortBy === "relevance" && search.lookbackHours < 24);
    } catch (err) {
      console.error("scheduled cycle failed:", err);
    }
    await sleep(60_000);
  }
})();

console.log(`Lead bot running. Searching every ${search.everyHours}h (last ${search.lookbackHours}h, by ${search.sortBy}) with ${search.queries.length} queries. Ctrl+C to stop.`);
let offset = 0;
while (!stopping) {
  try {
    const updates = await api.getUpdates(offset, 25);
    for (const u of updates) {
      offset = u.update_id + 1;
      try {
        await bot.handleUpdate(u);
      } catch (err) {
        console.error(`update ${u.update_id} failed:`, err);
      }
    }
  } catch (err) {
    console.error("polling failed, retrying in 5s:", err);
    await sleep(5000);
  }
}
console.log("Lead bot stopped.");
process.exit(0);
