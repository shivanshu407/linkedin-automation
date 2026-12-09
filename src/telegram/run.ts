import { setTimeout as sleep } from "node:timers/promises";
import { createApp } from "../app.js";
import { loadTelegramConfig } from "../config.js";
import { TelegramApi } from "./api.js";
import { LeadBot } from "./bot.js";

// Long-polls Telegram, so the bot needs no domain, HTTPS or open port.
const { deps, store } = createApp();
const tgCfg = loadTelegramConfig();
const api = new TelegramApi(tgCfg.botToken);
const bot = new LeadBot(api, store, deps, tgCfg.ownerChatId);

let stopping = false;
process.on("SIGINT", () => (stopping = true));
process.on("SIGTERM", () => (stopping = true));

console.log("Lead bot running. Ctrl+C to stop.");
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
