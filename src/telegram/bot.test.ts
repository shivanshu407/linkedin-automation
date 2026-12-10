import { describe, expect, it } from "vitest";
import { readDataset } from "../dataset/export.js";
import { sampleScore, samplePost } from "../leads/fixtures.js";
import { LeadStore } from "../leads/store.js";
import { memoryDeps, type FakeResponse } from "../test-helpers.js";
import type { SendOptions, TelegramPort, TgMessage, TgUpdate } from "./api.js";
import { LeadBot } from "./bot.js";

const OWNER = 848569172;
const STRANGER = 111;

class FakeTelegram implements TelegramPort {
  sent: { text: string; opts?: SendOptions }[] = [];
  edited: { messageId: number; text: string; opts?: SendOptions }[] = [];
  answers: (string | undefined)[] = [];
  private nextId = 100;
  async sendMessage(_chat: number, text: string, opts?: SendOptions): Promise<TgMessage> {
    this.sent.push({ text, opts });
    return { message_id: this.nextId++, chat: { id: OWNER } };
  }
  async editMessageText(_chat: number, messageId: number, text: string, opts?: SendOptions) {
    this.edited.push({ messageId, text, opts });
  }
  async answerCallback(_id: string, text?: string) {
    this.answers.push(text);
  }
  async getUpdates(): Promise<TgUpdate[]> {
    return [];
  }
}

function setup(claude: FakeResponse = { parsed_output: { comment: "shorter comment", dm: "shorter dm" } }, capUsd = 160) {
  const { deps, db, cap, parse } = memoryDeps(claude, capUsd);
  const store = new LeadStore(db);
  const tg = new FakeTelegram();
  const bot = new LeadBot(tg, store, deps, OWNER);
  const leadId = store.createLead(samplePost, sampleScore, { comment: "first comment", dm: "first dm" });
  return { bot, store, tg, db, cap, parse, leadId };
}

let updateId = 1;
const tap = (data: string, chat = OWNER): TgUpdate => ({
  update_id: updateId++,
  callback_query: { id: `cb${updateId}`, data, from: { id: chat }, message: { message_id: 100, chat: { id: chat } } },
});
const text = (t: string, chat = OWNER): TgUpdate => ({
  update_id: updateId++,
  message: { message_id: 500 + updateId, chat: { id: chat }, text: t },
});

describe("LeadBot", () => {
  it("sends a lead card with approve, don't respond and edit buttons", async () => {
    const { bot, tg, store, leadId } = setup();
    await bot.sendLead(leadId);
    expect(tg.sent[0]!.opts!.buttons![0]!.map((b) => b.text)).toEqual(["✅ Approve", "🚫 Don't respond", "✏️ Edit"]);
    expect(store.getLead(leadId)!.tgMessageId).toBe(100);
    expect(store.events(leadId).map((e) => e.action)).toEqual(["created", "shown"]);
  });

  it("on approve, closes the card and sends the comment and DM as plain messages to copy", async () => {
    const { bot, tg, store, leadId } = setup();
    await bot.sendLead(leadId);
    await bot.handleUpdate(tap(`a:${leadId}`));
    expect(store.getLead(leadId)!.status).toBe("approved");
    expect(tg.edited[0]).toMatchObject({ messageId: 100 });
    expect(tg.edited[0]!.opts?.buttons).toBeUndefined();
    const texts = tg.sent.map((m) => m.text);
    expect(texts).toContain("first comment");
    expect(texts).toContain("first dm");
  });

  it("on don't respond, closes the lead without sending anything to copy", async () => {
    const { bot, tg, store, leadId } = setup();
    await bot.sendLead(leadId);
    await bot.handleUpdate(tap(`s:${leadId}`));
    expect(store.getLead(leadId)!.status).toBe("skipped");
    expect(tg.edited).toHaveLength(1);
    expect(tg.sent).toHaveLength(1);
  });

  it("ignores a second tap on a lead that is already decided", async () => {
    const { bot, tg, store, leadId } = setup();
    await bot.handleUpdate(tap(`s:${leadId}`));
    await bot.handleUpdate(tap(`a:${leadId}`));
    expect(store.getLead(leadId)!.status).toBe("skipped");
    expect(tg.answers.at(-1)).toBe("Already skipped.");
  });

  it("ignores taps and messages from anyone but the owner", async () => {
    const { bot, tg, store, leadId } = setup();
    await bot.handleUpdate(tap(`a:${leadId}`, STRANGER));
    await bot.handleUpdate(text("/start", STRANGER));
    expect(store.getLead(leadId)!.status).toBe("pending");
    expect(tg.sent).toHaveLength(0);
  });

  it("on edit, asks what to change, then has Claude rewrite and sends a new card", async () => {
    const { bot, tg, store, db, leadId } = setup();
    await bot.sendLead(leadId);
    await bot.handleUpdate(tap(`e:${leadId}`));
    expect(store.getLead(leadId)!.status).toBe("editing");
    expect(tg.sent.at(-1)!.opts?.forceReply).toBe(true);

    await bot.handleUpdate(text("make it shorter and mention Shopify"));
    const lead = store.getLead(leadId)!;
    expect(lead).toMatchObject({ status: "pending", draft: { version: 2, comment: "shorter comment", dm: "shorter dm" } });
    expect(tg.edited.at(-1)!.text).toContain("Revised");
    expect(tg.sent.at(-1)!.opts!.buttons).toBeDefined();
    expect(tg.sent.at(-1)!.text).toContain("shorter comment");

    const [call] = readDataset(db, "revise");
    expect(call!.input).toContain("make it shorter and mention Shopify");
    expect(call!.input).toContain("first comment");
    expect(store.events(leadId).map((e) => e.action)).toContain("revised");
  });

  it("tells the owner when the Claude cap blocks a rewrite, and keeps the lead usable", async () => {
    const { bot, tg, store, cap, parse, leadId } = setup(undefined, 160);
    cap.record("claude-opus-5-5", "earlier", { input_tokens: 0, output_tokens: 8_000_000 }); // $160
    await bot.handleUpdate(tap(`e:${leadId}`));
    await bot.handleUpdate(text("shorter"));
    expect(parse).not.toHaveBeenCalled();
    expect(tg.sent.at(-1)!.text).toContain("monthly cap");
    expect(store.getLead(leadId)).toMatchObject({ status: "pending", draft: { version: 1 } });
  });

  it("cancels an edit with /cancel", async () => {
    const { bot, store, tg, leadId } = setup();
    await bot.handleUpdate(tap(`e:${leadId}`));
    await bot.handleUpdate(text("/cancel"));
    expect(store.getLead(leadId)!.status).toBe("pending");
    expect(tg.sent.at(-1)!.text).toBe("Edit cancelled.");
  });

  it("explains when a message arrives but no lead is waiting for edits", async () => {
    const { bot, tg, parse } = setup();
    await bot.handleUpdate(text("hello"));
    expect(parse).not.toHaveBeenCalled();
    expect(tg.sent.at(-1)!.text).toContain("Nothing is waiting for edits");
  });

  it("moves edit focus to the newest lead the owner taps edit on", async () => {
    const { bot, store, leadId } = setup();
    const second = store.createLead({ ...samplePost, id: "urn:li:activity:2" }, sampleScore, { comment: "c", dm: "d" });
    await bot.handleUpdate(tap(`e:${leadId}`));
    await bot.handleUpdate(tap(`e:${second}`));
    expect(store.getLead(leadId)!.status).toBe("pending");
    expect(store.editingLead()).toBe(second);
  });
});

describe("LeadBot search command", () => {
  it("starts a search on /search and replies with what the runner says", async () => {
    const { deps, db } = memoryDeps({ parsed_output: {} });
    const tg = new FakeTelegram();
    let started = 0;
    const bot = new LeadBot(tg, new LeadStore(db), deps, OWNER, async () => {
      started++;
      return "Searching now.";
    });
    await bot.handleUpdate(text("/search"));
    expect(started).toBe(1);
    expect(tg.sent.at(-1)!.text).toBe("Searching now.");
  });

  it("sends plain notifications to the owner", async () => {
    const { deps, db } = memoryDeps({ parsed_output: {} });
    const tg = new FakeTelegram();
    await new LeadBot(tg, new LeadStore(db), deps, OWNER).notify("done");
    expect(tg.sent).toEqual([{ text: "done", opts: undefined }]);
  });
});

describe("LeadBot profile command", () => {
  it("passes the link after /profile to the profile handler, or nothing when there is none", async () => {
    const { deps, db } = memoryDeps({ parsed_output: {} });
    const tg = new FakeTelegram();
    const links: (string | undefined)[] = [];
    const bot = new LeadBot(tg, new LeadStore(db), deps, OWNER, undefined, async (link) => {
      links.push(link);
      return "ok";
    });
    await bot.handleUpdate(text("/profile linkedin.com/in/me"));
    await bot.handleUpdate(text("/profile"));
    expect(links).toEqual(["linkedin.com/in/me", undefined]);
    expect(tg.sent.map((m) => m.text)).toEqual(["ok", "ok"]);
  });
});
