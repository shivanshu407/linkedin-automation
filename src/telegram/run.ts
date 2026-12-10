import { setTimeout as sleep } from "node:timers/promises";
import { createApp } from "../app.js";
import { loadTelegramConfig } from "../config.js";
import { AppState } from "../db.js";
import { ApifyClient, ApifyPostSource } from "../leads/apify.js";
import { loadSearchConfig } from "../leads/searches.js";
import { runCycle, summaryText } from "../pipeline.js";
import { CycleScheduler } from "../scheduler.js";
import { handleProfileCommand } from "../sender/refresh.js";
import { TelegramApi } from "./api.js";
import { LeadBot } from "./bot.js";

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
const scheduler = new CycleScheduler(
  async (postedSince) => {
    console.log(`cycle starting (posts since ${postedSince})`);
    const summary = await runCycle({ source, store, deps, sink: bot, search, postedSince });
    console.log("cycle done:", summary);
    await bot.notify(summaryText(summary));
  },
  new AppState(db),
  search.everyHours,
  undefined,
  search.lookbackHours,
);

const apify = new ApifyClient(apifyToken);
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
);

let stopping = false;
process.on("SIGINT", () => (stopping = true));
process.on("SIGTERM", () => (stopping = true));

// Schedule loop: checks once a minute whether a cycle is due.
void (async () => {
  while (!stopping) {
    try {
      await scheduler.tick();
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
