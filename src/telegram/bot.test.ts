import { describe, expect, it, vi } from "vitest";
import { readDataset } from "../dataset/export.js";
import { scorePost } from "../claude/scorer.js";
import { sampleScore, samplePost } from "../leads/fixtures.js";
import { LeadStore } from "../leads/store.js";
import { memoryDeps, type FakeResponse } from "../test-helpers.js";
import type { SendOptions, TelegramPort, TgMessage, TgUpdate } from "./api.js";
import { LeadBot } from "./bot.js";
import { AppState } from "../db.js";
import { SendQueue } from "../sending/queue.js";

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

describe("Office prospects", () => {
  const draft = { comment: "How do clinics share slots?", dm: "Sam, here's an idea." };
  function office(cap = 160) {
    const { db, deps, parse } = memoryDeps([{ parsed_output: sampleScore }, { parsed_output: draft }], cap);
    const tg = new FakeTelegram();
    const store = new LeadStore(db, () => new Date("2026-12-14T00:00:00Z"));
    const queue = new SendQueue(db, new AppState(db));
    const controls = {
      stopped: () => queue.isPaused(),
      stop: () => queue.setPaused(true),
      start: () => { queue.setPaused(false); return "Running"; },
    };
    const search = vi.fn(async () => "searching");
    const profile = vi.fn(async () => "updating");
    const bot = new LeadBot(tg, store, deps, OWNER, search, profile, queue, undefined, controls);
    store.saveOpportunity({ ...samplePost, authorUrl: "https://www.linkedin.com/in/sam/" }, "Excel <orders>");
    return { bot, tg, store, queue, parse, db, deps, controls, search, profile };
  }

  it("keeps Haiku-only opportunities quiet and shows no rating until the owner asks for a draft", async () => {
    const { bot, tg, parse, queue, store } = office();
    await bot.handleUpdate(text("/prospects"));
    expect(tg.sent[0]?.text).toContain("Excel &lt;orders&gt;");
    expect(tg.sent[0]?.text).not.toContain("/10");
    expect(parse).not.toHaveBeenCalled();
    const promote = tg.sent[0]!.opts!.buttons![0]![0]!.callback_data!;
    await bot.handleUpdate(tap(promote, STRANGER));
    expect(parse).not.toHaveBeenCalled();
    await Promise.all([bot.handleUpdate(tap(promote)), bot.handleUpdate(tap(promote))]);
    await bot.handleUpdate(tap(promote));
    expect(parse).toHaveBeenCalledTimes(2);
    expect(tg.sent).toHaveLength(2);
    expect(tg.sent[1]!.text).toContain(draft.comment);
    expect(store.getLead(1)?.status).toBe("pending");
    expect(store.recentProspects()).toHaveLength(0);
    expect(queue.jobsForLead(1)).toHaveLength(0);
    await bot.handleUpdate(tap("a:1"));
    await bot.handleUpdate(tap("a:1"));
    expect(queue.jobsForLead(1).map(job => job.kind)).toEqual(["comment", "connect", "dm"]);
  });

  it("pages past a dismissed item without skipping another prospect", async () => {
    const { bot, tg, store, parse } = office();
    for (let i = 2; i <= 7; i++) {
      store.saveOpportunity({ ...samplePost, id: String(i), text: "Post " + i }, "New opportunity");
    }
    await bot.handleUpdate(text("/prospects"));
    const buttons = tg.sent[0]!.opts!.buttons!;
    expect(buttons).toHaveLength(6);
    await bot.handleUpdate(tap(buttons[4]![1]!.callback_data!));
    await bot.handleUpdate(tap(buttons[4]![0]!.callback_data!));
    await bot.handleUpdate(tap(buttons[5]![0]!.callback_data!));
    expect(tg.sent[1]!.text).toContain("Post 2");
    expect(tg.sent[1]!.text).toContain(samplePost.text);
    expect(tg.sent[1]!.opts!.buttons!).toHaveLength(2);
    expect(parse).not.toHaveBeenCalled();
  });

  it("reuses the existing full score for a borderline prospect", async () => {
    const { db, deps, parse } = memoryDeps([
      { parsed_output: { ...sampleScore, fit_score: 5 } }, { parsed_output: draft },
    ]);
    const tg = new FakeTelegram();
    const store = new LeadStore(db);
    store.savePost(samplePost);
    await scorePost(deps, samplePost);
    const bot = new LeadBot(tg, store, deps, OWNER, undefined, undefined, undefined, undefined, {
      stopped: () => false, stop: () => {}, start: () => "started",
    });
    await bot.handleUpdate(text("/prospects"));
    await bot.handleUpdate(tap(tg.sent[0]!.opts!.buttons![0]![0]!.callback_data!));
    expect(parse).toHaveBeenCalledTimes(2);
    expect(store.getLead(1)?.draft.comment).toBe(draft.comment);
  });

  it("restores an interrupted promotion without rescoring or sending twice", async () => {
    const { store, deps, db, controls, queue, tg, parse } = office();
    store.requestPromotion(1);
    await scorePost(deps, samplePost);
    const reopened = new LeadStore(db, () => new Date("2026-12-14T01:00:00Z"));
    const bot = new LeadBot(tg, reopened, deps, OWNER, undefined, undefined, queue, undefined, controls);
    await bot.resumePromotion();
    await bot.resumePromotion();
    expect(parse).toHaveBeenCalledTimes(2);
    expect(tg.sent).toHaveLength(1);
    expect(reopened.getLead(1)?.draft).toMatchObject(draft);
    expect(reopened.pendingPromotion()).toBeUndefined();
  });

  it("retains the draft if Telegram is offline and retries delivery without another paid call", async () => {
    const { bot, store, tg, parse } = office();
    vi.spyOn(tg, "sendMessage").mockRejectedValueOnce(new Error("offline"));
    await bot.handleUpdate(tap("promote:1"));
    expect(store.getLead(1)?.tgMessageId).toBeNull();
    expect(tg.sent[0]?.text).toContain("saved for retry");
    await bot.handleUpdate(tap("promote:1"));
    expect(store.getLead(1)?.tgMessageId).toEqual(expect.any(Number));
    expect(tg.sent.at(-1)?.text).toContain(draft.dm);
    expect(parse).toHaveBeenCalledTimes(2);
    expect(store.activityLastDay().leads).toBe(1);
  });

  it("resumes between scoring and drafting without losing the approved request", async () => {
    const { bot, store, tg, parse, controls, deps } = office();
    const record = deps.log.record.bind(deps.log);
    vi.spyOn(deps.log, "record").mockImplementationOnce(entry => {
      record(entry);
      controls.stop();
    });
    await bot.handleUpdate(tap("promote:1"));
    expect(parse).toHaveBeenCalledOnce();
    expect(store.pendingPromotion()).toBe(1);
    expect(tg.sent).toHaveLength(0);
    controls.start();
    await bot.resumePromotion();
    expect(parse).toHaveBeenCalledTimes(2);
    expect(tg.sent[0]!.text).toContain(draft.comment);
  });

  it("preserves a capped request across the 72-hour window without recurring warnings", async () => {
    const { bot, db, tg, parse } = office(0.000001);
    await bot.handleUpdate(tap("promote:1"));
    await bot.resumePromotion();
    expect(tg.sent).toHaveLength(1);
    expect(tg.sent[0]?.text).toContain("budget");
    expect(parse).not.toHaveBeenCalled();
    const later = new LeadStore(db, () => new Date("2026-12-18T00:00:00Z"));
    expect(later.pendingPromotion()).toBe(1);
    expect(later.prospectPage().items[0]?.requested).toBe(true);
  });

  it("uses the same pause and resume as the dashboard and blocks new work while stopped", async () => {
    const { bot, parse, queue, store, search, profile } = office();
    const leadId = store.createLead({ ...samplePost, id: "2" }, sampleScore, draft);
    await bot.handleUpdate(tap(`e:${leadId}`));
    await bot.handleUpdate(text("/pause"));
    expect(queue.isPaused()).toBe(true);
    await bot.handleUpdate(text("shorter"));
    await bot.handleUpdate(text("/search"));
    await bot.handleUpdate(text("/profile https://linkedin.com/in/sam/"));
    await bot.handleUpdate(tap("promote:1"));
    await bot.handleUpdate(tap(`a:${leadId}`));
    expect(search).not.toHaveBeenCalled();
    expect(profile).not.toHaveBeenCalled();
    expect(parse).not.toHaveBeenCalled();
    expect(queue.jobsForLead(leadId)).toHaveLength(0);
    expect(store.editingLead()).toBe(leadId);
    await bot.handleUpdate(text("/resume"));
    expect(queue.isPaused()).toBe(false);
    await bot.handleUpdate(text("/search"));
    expect(search).toHaveBeenCalledOnce();
  });

  it("leaves the lead pending if the Chrome queue write fails", async () => {
    const { bot, db, queue, store } = office();
    await bot.handleUpdate(tap("promote:1"));
    db.exec("CREATE TRIGGER stop_invite BEFORE INSERT ON send_jobs WHEN NEW.kind='connect' BEGIN SELECT RAISE(ABORT,'failed invite'); END;");
    await expect(bot.handleUpdate(tap("a:1"))).rejects.toThrow("failed invite");
    expect(queue.jobsForLead(1)).toHaveLength(0);
    expect(store.getLead(1)?.status).toBe("pending");
  });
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
  it("shows the owner a linked shortlist on request without creating leads, drafts or sends", async () => {
    const { deps, db, parse } = memoryDeps({ parsed_output: { ...sampleScore, fit_score: 5, reason: "Scope <unclear>" } });
    const tg = new FakeTelegram();
    const store = new LeadStore(db);
    const bot = new LeadBot(tg, store, deps, OWNER);
    await bot.handleUpdate(text("/prospects", STRANGER));
    expect(tg.sent).toHaveLength(0);
    await bot.handleUpdate(text("/prospects"));
    expect(tg.sent[0]?.text).toContain("No additional");
    store.savePost(samplePost);
    await scorePost(deps, samplePost);
    await bot.handleUpdate(text("/prospects@Linkedinkabot"));
    expect(tg.sent[1]?.text).toContain(samplePost.url);
    expect(tg.sent[1]?.text).toContain("Scope &lt;unclear&gt;");
    expect(tg.sent[1]?.opts).toEqual({ html: true });
    expect(store.activityLastDay().leads).toBe(0);
    expect(parse).toHaveBeenCalledTimes(1);
  });

  it("shows status only to the owner, without starting a search or submitting an edit", async () => {
    const { deps, db, parse } = memoryDeps({ parsed_output: {} });
    const tg = new FakeTelegram();
    const store = new LeadStore(db);
    const id = store.createLead(samplePost, sampleScore, { comment: "c", dm: "d" });
    store.setStatus(id, "editing");
    const bot = new LeadBot(tg, store, deps, OWNER, undefined, undefined, undefined, () => "Last search at noon");
    await bot.handleUpdate(text("/status", STRANGER));
    expect(tg.sent).toHaveLength(0);
    await bot.handleUpdate(text("/status@Linkedinkabot"));
    expect(tg.sent[0]?.text).toContain("Last search at noon");
    expect(tg.sent[0]?.text).toContain("1 lead");
    expect(store.editingLead()).toBe(id);
    expect(parse).not.toHaveBeenCalled();
  });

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

describe("LeadBot with the Chrome sender", () => {
  function setupSending(authorUrl: string | undefined = "https://www.linkedin.com/in/sam/") {
    const { deps, db } = memoryDeps({ parsed_output: { comment: "c", dm: "d" } });
    const store = new LeadStore(db);
    const tg = new FakeTelegram();
    const queue = new SendQueue(db, new AppState(db));
    const bot = new LeadBot(tg, store, deps, OWNER, undefined, undefined, queue);
    const leadId = store.createLead({ ...samplePost, authorUrl }, sampleScore, { comment: "first comment", dm: "first dm" });
    return { bot, store, tg, queue, leadId };
  }

  it("on approve, queues the comment, connection request and automatic DM, and shows the DM text", async () => {
    const { bot, tg, queue, leadId, store } = setupSending();
    await bot.sendLead(leadId);
    await bot.handleUpdate(tap(`a:${leadId}`));
    expect(queue.jobsForLead(leadId).map((j) => j.kind)).toEqual(["comment", "connect", "dm"]);
    expect(tg.edited[0]!.text).toContain("Your Chrome will post the comment, then a connection request, then the DM once they accept.");
    const texts = tg.sent.map((m) => m.text);
    expect(texts).toContain(`✉️ This DM goes to ${samplePost.authorName} automatically once they accept 👇`);
    expect(texts).toContain("first dm");
    expect(texts).not.toContain("first comment");
    expect(store.events(leadId).map((e) => e.action)).toContain("queued");
  });

  it("says when a DM is dropped because they never accepted", async () => {
    const { bot, tg, queue, store, leadId } = setupSending();
    queue.enqueueLead(store.getLead(leadId)!);
    const dm = queue.jobsForLead(leadId).find((j) => j.kind === "dm")!;
    const job = queue.finish(dm.id, false, "NOT_ACCEPTED: no acceptance within 14 days")!;
    await bot.sendResult(job, { dryRun: false });
    expect(tg.sent.at(-1)!.text).toBe(`⌛ ${samplePost.authorName} hasn't accepted your connection request in 14 days, so the DM won't be sent.`);
  });

  it("on a failed DM, gives the text to send by hand", async () => {
    const { bot, tg, queue, store, leadId } = setupSending();
    queue.enqueueLead(store.getLead(leadId)!);
    const dm = queue.jobsForLead(leadId).find((j) => j.kind === "dm")!;
    const job = queue.finish(dm.id, false, "NO_MESSAGE_BOX: x")!;
    await bot.sendResult(job, { dryRun: false });
    const [warn, text] = tg.sent.slice(-2);
    expect(warn!.text).toContain("Send it by hand (text below).");
    expect(warn!.opts!.buttons![0]![0]).toMatchObject({ text: "Open profile" });
    expect(text!.text).toBe("first dm");
  });

  it("says when there's no profile to connect with, and when sending is paused", async () => {
    const { bot, tg, queue, leadId } = setupSending("https://www.linkedin.com/company/acme/");
    queue.setPaused(true);
    await bot.sendLead(leadId);
    await bot.handleUpdate(tap(`a:${leadId}`));
    expect(tg.edited[0]!.text).toContain("no personal profile link");
    expect(tg.sent.map((m) => m.text)).toContain("⏸ Sending is paused, so this goes out after /resume.");
  });

  it("pauses, resumes and shows the queue", async () => {
    const { bot, tg, queue } = setupSending();
    await bot.handleUpdate(text("/pause"));
    expect(queue.isPaused()).toBe(true);
    await bot.handleUpdate(text("/resume"));
    expect(queue.isPaused()).toBe(false);
    await bot.handleUpdate(text("/queue"));
    expect(tg.sent.at(-1)!.text).toBe("📋 0 actions waiting.\nLast 24h: 0/15 comments, 0/10 connection requests, 0/15 DMs.");
  });

  it("reports a sent comment", async () => {
    const { bot, tg, queue, store, leadId } = setupSending();
    queue.enqueueLead(store.getLead(leadId)!);
    const job = queue.finish(queue.claimNext()!.id, true)!;
    await bot.sendResult(job, { dryRun: false, detail: "comment is showing on the post" });
    expect(tg.sent.at(-1)!.text).toBe(`✅ Done: comment on ${samplePost.authorName}'s post (comment is showing on the post).`);
  });

  it("on a failed comment, gives the text to post by hand and says the connection request was cancelled", async () => {
    const { bot, tg, queue, store, leadId } = setupSending();
    queue.enqueueLead(store.getLead(leadId)!);
    const job = queue.finish(queue.claimNext()!.id, false, "NO_COMMENT_BOX: comments are off")!;
    await bot.sendResult(job, { dryRun: false });
    const [warn, comment] = tg.sent.slice(-2);
    expect(warn!.text).toContain("Couldn't send the comment");
    expect(warn!.text).toContain("The connection request was cancelled too.");
    expect(warn!.opts!.buttons![0]![0]).toMatchObject({ text: "Open post", url: samplePost.url });
    expect(comment!.text).toBe("first comment");
  });

  it("pauses all sending when LinkedIn asks for verification", async () => {
    const { bot, tg, queue, store, leadId } = setupSending();
    queue.enqueueLead(store.getLead(leadId)!);
    const job = queue.finish(queue.claimNext()!.id, false, "CHECKPOINT: LinkedIn wants you to sign in")!;
    await bot.sendResult(job, { dryRun: false });
    expect(queue.isPaused()).toBe(true);
    expect(tg.sent.map((m) => m.text).join("\n")).toContain("All sending is paused");
  });

  it("doesn't offer the text again when the comment may already be posted", async () => {
    const { bot, tg, queue, store, leadId } = setupSending();
    queue.enqueueLead(store.getLead(leadId)!);
    const job = queue.finish(queue.claimNext()!.id, false, "UNCONFIRMED: clicked but didn't see it")!;
    await bot.sendResult(job, { dryRun: false });
    expect(tg.sent.at(-1)!.text).toContain("It may have gone through");
    expect(tg.sent.map((m) => m.text)).not.toContain("first comment");
  });

  it("reports a dry run without counting anything as sent", async () => {
    const { bot, tg, queue, store, leadId } = setupSending();
    queue.enqueueLead(store.getLead(leadId)!);
    const claimed = queue.claimNext()!;
    const job = queue.requeue(claimed.id)!;
    await bot.sendResult(job, { dryRun: true, detail: 'found the comment box and the "Comment" button' });
    expect(tg.sent.at(-1)!.text).toContain("🧪 Dry run OK for the comment");
    expect(queue.get(job.id)!.status).toBe("queued");
  });

  it("explains sending isn't set up when there's no queue", async () => {
    const { bot, tg } = setup();
    await bot.handleUpdate(text("/pause"));
    expect(tg.sent.at(-1)!.text).toMatch(/isn't set up/);
  });
});

describe("LeadBot in a group chat", () => {
  it("understands commands with the bot's name appended, as Telegram sends them in groups", async () => {
    const { bot, tg } = setup();
    await bot.handleUpdate(text("/help@Linkedinkabot"));
    expect(tg.sent.at(-1)!.text).toContain("I send you LinkedIn leads");
    await bot.handleUpdate(text("/pause@Linkedinkabot"));
    expect(tg.sent.at(-1)!.text).toMatch(/isn't set up/);
  });
});
