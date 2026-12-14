import { existsSync, mkdirSync, readFileSync, realpathSync, writeFileSync } from "node:fs";
import { randomBytes } from "node:crypto";
import { execFile } from "node:child_process";
import { DatabaseSync } from "node:sqlite";
import { once } from "node:events";
import { setTimeout as sleep } from "node:timers/promises";
import { createApp } from "../app.js";
import { AppState, openDb } from "../db.js";
import { loadConfig, loadTelegramConfig } from "../config.js";
import { LeadStore } from "../leads/store.js";
import { OFFICE_QUERIES } from "../leads/office-queries.js";
import { createSendApi } from "../sending/api.js";
import { TelegramApi } from "../telegram/api.js";
import { LeadBot } from "../telegram/bot.js";
import { backupIfDue } from "./backup.js";
import { Office } from "./controller.js";
import { Reviews } from "./review.js";
import { officeServer } from "./server.js";

const live = process.argv.includes("--live");
const pilotPath = "data/office-pilot.db";
if (live) {
  if (existsSync(".env")) process.loadEnvFile(".env");
  const path = process.env.OFFICE_DB_PATH?.trim();
  if (!path || !existsSync(path) || (existsSync(pilotPath) && realpathSync(path) === realpathSync(pilotPath))) {
    throw new Error("Set OFFICE_DB_PATH to the reconciled local database after stopping the GCP service.");
  }
  const source = new DatabaseSync(path,{readOnly:true});
  try {
    const state = new AppState(source);
    if (state.get("office.imported") !== "1" || state.get("office.pilot") === "1") {
      throw new Error("Use office:import to prepare a verified local database before live mode.");
    }
  } finally { source.close(); }
  if (!process.env.SENDER_API_TOKEN?.trim() || !process.env.ANTHROPIC_API_KEY?.trim()) {
    throw new Error("Live mode needs the sender and Claude credentials.");
  }
  loadTelegramConfig();
  process.env.DB_PATH = path;
}

mkdirSync("data",{recursive:true});
const keyPath = "data/office-discovery.key";
if (!existsSync(keyPath)) writeFileSync(keyPath,randomBytes(32).toString("hex"),{flag:"wx",mode:0o600});
const key = readFileSync(keyPath,"utf8").trim();
const app = live ? createApp() : undefined;
const db = app?.db ?? openDb(pilotPath);
if (!live) new AppState(db).set("office.pilot","1");
const store = app?.store ?? new LeadStore(db);
const office = new Office(db,live ? "live" : "pilot",store,OFFICE_QUERIES,loadConfig().claudeMonthlyCapUsd);
const server = officeServer(office,key);
server.listen(47616,"127.0.0.1");
await once(server,"listening");
console.log(`Office ${office.mode} at http://127.0.0.1:47616/ — pairing key in ${keyPath}`);
if (process.platform === "win32" && process.argv.includes("--open")) {
  execFile("explorer.exe",["http://127.0.0.1:47616/"],{windowsHide:true},() => {});
}

if (app) {
  const {botToken,ownerChatId} = loadTelegramConfig();
  const api = new TelegramApi(botToken);
  app.deps.paused = () => office.stopped();
  const bot = new LeadBot(api,store,app.deps,ownerChatId,
    async () => office.discovery.requestSearch(),
    async link => {
      const active = app.senders.active();
      return link ? "Profile refresh is unavailable in local mode. Your saved voice is unchanged."
        : active ? `Using the saved voice from ${active.url}` : "No saved voice. Using the existing company profile.";
    },office.queue,() => office.report(),office);
  office.notify = message => bot.notify(message);
  const reviews = new Reviews(db,store,app.deps,id => bot.sendLead(id));
  const sender = createSendApi({queue:office.queue,token:process.env.SENDER_API_TOKEN!.trim(),office,
    onResult:(job,info) => bot.sendResult(job,info)});
  sender.listen(Number(process.env.SENDER_API_PORT ?? 47615),"127.0.0.1");
  await once(sender,"listening");

  const maintain = async () => {
    try {
      office.backup = await backupIfDue(db,process.env);
    } catch {
      if (!office.backup.startsWith("Backup failed")) {
        await bot.notify("Office backup failed. Check Google Drive and the backup configuration.").catch(() => {});
      }
      office.backup = "Backup failed. Check the Drive folder and key.";
    }
  };
  void maintain();
  setInterval(maintain,60_000);

  async function work() {
    for (;;) {
      try {
        if (!office.stopped()) {
          await bot.resumePromotion();
          if (await reviews.step()) continue;
        }
      } catch {
        office.hold("Review interrupted. Check the local database before restarting.");
      }
      await sleep(1000);
    }
  }
  void work();

  // Drain pending commands before enabling browser activity after startup or loss of Telegram.
  let offset = Number(office.state.get("office.telegramOffset") ?? "0");
  for (;;) {
    try {
      const updates = await api.getUpdates(offset,office.telegram ? 25 : 0);
      const pause = updates.findLast(u => u.message?.chat.id === ownerChatId && /^\/pause(?:@\w+)?\s*$/i.test(u.message.text ?? ""));
      if (pause) office.stop();
      for (const update of updates) {
        try {
          const superseded = pause && update.update_id < pause.update_id && /^\/resume(?:@\w+)?\s*$/i.test(update.message?.text ?? "");
          if (!superseded) await bot.handleUpdate(update);
        } catch {
          console.error("Unable to process Telegram update",update.update_id);
        }
        offset = update.update_id+1;
        office.state.set("office.telegramOffset",String(offset));
      }
      if (!updates.length) office.telegram=true;
    } catch {
      office.telegram=false;
      await sleep(5000);
    }
  }
}
