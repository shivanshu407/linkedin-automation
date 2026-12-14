import { reviseDraft } from "../claude/drafter.js";
import { SpendCapReachedError } from "../claude/spend-cap.js";
import type { ClaudeDeps } from "../claude/structured-call.js";
import type { LeadStore } from "../leads/store.js";
import type { ResultInfo } from "../sending/api.js";
import type { SendJob, SendQueue } from "../sending/queue.js";
import type { TelegramPort, TgMessage, TgUpdate } from "./api.js";
import { escapeHtml, leadButtons, leadCardText, parseCallback, prospectList } from "./card.js";

const HELP =
  "I send you LinkedIn leads with a drafted comment and DM.\n" +
  "✅ Approve: I send the final text, ready to copy.\n" +
  "🚫 Don't respond: the lead is closed.\n" +
  "✏️ Edit: type what to change and I rewrite it.\n" +
  "/cancel stops an edit.\n" +
  "/status shows the last search and 24-hour totals. Scheduled searches only send leads or warnings.\n" +
  "/prospects lists recent projects worth checking by hand.\n" +
  "/search runs a LinkedIn search now instead of waiting for the schedule.\n" +
  "/profile <linkedin.com/in/... link> reads that account so drafts sound like its owner. /profile alone shows the current one.\n" +
  "When the Chrome sender is set up, ✅ Approve queues the comment and connection request instead.\n" +
  "/pause stops all sending, /resume restarts it, /queue shows what's waiting and today's counts.";

/**
 * The Telegram side of lead review. Only the owner's chat is served; everything else is ignored.
 * Every tap and edit is logged to lead_events, so it can be joined to the dataset.
 */
export class LeadBot {
  constructor(
    private readonly tg: TelegramPort,
    private readonly store: LeadStore,
    private readonly deps: ClaudeDeps,
    private readonly ownerChatId: number,
    /** Starts a search cycle now; returns the reply to send. Set by the runner. */
    private readonly onSearch?: () => Promise<string>,
    /** Reads a LinkedIn account for the drafting voice (with a link) or describes the current one (without). */
    private readonly onProfile?: (link?: string) => Promise<string>,
    /** When set, Approve queues LinkedIn actions for the Chrome sender instead of only sending copy-paste text. */
    private readonly sending?: SendQueue,
    private readonly searchStatus?: () => string,
  ) {}

  async notify(text: string): Promise<void> {
    await this.tg.sendMessage(this.ownerChatId, text);
  }

  async sendLead(leadId: number): Promise<void> {
    const lead = this.store.getLead(leadId);
    if (!lead) throw new Error(`Lead ${leadId} not found`);
    const msg = await this.tg.sendMessage(this.ownerChatId, leadCardText(lead), { html: true, buttons: leadButtons(leadId) });
    this.store.setMessageId(leadId, msg.message_id);
    this.store.logEvent(leadId, "shown", `v${lead.draft.version}`);
  }

  async handleUpdate(update: TgUpdate): Promise<void> {
    if (update.callback_query) return this.handleCallback(update.callback_query);
    if (update.message) return this.handleMessage(update.message);
  }

  private isOwner(msg: TgMessage | undefined): boolean {
    return msg?.chat.id === this.ownerChatId;
  }

  private async closeCard(leadId: number, note: string): Promise<void> {
    const lead = this.store.getLead(leadId);
    if (!lead?.tgMessageId) return;
    await this.tg.editMessageText(this.ownerChatId, lead.tgMessageId, leadCardText(lead, note), { html: true });
  }

  private async handleCallback(cb: NonNullable<TgUpdate["callback_query"]>): Promise<void> {
    if (!this.isOwner(cb.message)) {
      await this.tg.answerCallback(cb.id);
      return;
    }
    const parsed = parseCallback(cb.data);
    const lead = parsed && this.store.getLead(parsed.leadId);
    if (!parsed || !lead) {
      await this.tg.answerCallback(cb.id, "This lead no longer exists.");
      return;
    }
    if (lead.status === "approved" || lead.status === "skipped") {
      await this.tg.answerCallback(cb.id, `Already ${lead.status}.`);
      return;
    }

    if (parsed.action === "approve") {
      this.store.setStatus(lead.id, "approved");
      this.store.logEvent(lead.id, "approved", `v${lead.draft.version}`);
      await this.tg.answerCallback(cb.id, "Approved");
      if (this.sending) return this.queueLead(lead.id);
      await this.closeCard(lead.id, "✅ <b>Approved.</b> Copy the two messages below.");
      await this.tg.sendMessage(this.ownerChatId, "💬 Comment for the post 👇", {
        buttons: [[{ text: "Open post", url: lead.post.url }]],
      });
      await this.tg.sendMessage(this.ownerChatId, lead.draft.comment);
      await this.tg.sendMessage(this.ownerChatId, `✉️ DM for ${lead.post.authorName} 👇`);
      await this.tg.sendMessage(this.ownerChatId, lead.draft.dm);
      return;
    }

    if (parsed.action === "skip") {
      this.store.setStatus(lead.id, "skipped");
      this.store.logEvent(lead.id, "skipped", `v${lead.draft.version}`);
      await this.tg.answerCallback(cb.id, "Won't respond");
      await this.closeCard(lead.id, "🚫 <b>Not responding.</b>");
      return;
    }

    // Edit: only one lead waits for instructions at a time.
    const waiting = this.store.editingLead();
    if (waiting !== undefined && waiting !== lead.id) this.store.setStatus(waiting, "pending");
    this.store.setStatus(lead.id, "editing");
    this.store.logEvent(lead.id, "edit_requested", `v${lead.draft.version}`);
    await this.tg.answerCallback(cb.id, "Tell me what to change");
    await this.tg.sendMessage(
      this.ownerChatId,
      `✏️ What should change for <b>${escapeHtml(lead.post.authorName)}</b>? Type it and send. /cancel to stop.`,
      { html: true, forceReply: true },
    );
  }

  private async handleMessage(msg: TgMessage): Promise<void> {
    if (!this.isOwner(msg) || !msg.text) return;
    // In group chats Telegram appends the bot's name to commands ("/search@Linkedinkabot"); drop it.
    const text = msg.text.trim().replace(/^(\/[a-z]+)@\w+/i, "$1");
    const editing = this.store.editingLead();

    if (text === "/start" || text === "/help") {
      await this.tg.sendMessage(this.ownerChatId, HELP);
      return;
    }
    if (text === "/prospects") {
      await this.tg.sendMessage(this.ownerChatId, prospectList(this.store.recentProspects()), { html: true });
      return;
    }
    if (text === "/status") {
      const { posts, leads } = this.store.activityLastDay();
      const totals = `Last 24h: ${posts} new post${posts === 1 ? "" : "s"}, ${leads} lead${leads === 1 ? "" : "s"}.`;
      await this.notify([totals, this.searchStatus?.(), "Use /prospects to check other possible projects."].filter(Boolean).join("\n"));
      return;
    }
    if (text === "/search") {
      await this.tg.sendMessage(this.ownerChatId, this.onSearch ? await this.onSearch() : "Search isn't set up here.");
      return;
    }
    if (text === "/profile" || text.startsWith("/profile ")) {
      const link = text.slice("/profile".length).trim() || undefined;
      await this.tg.sendMessage(this.ownerChatId, this.onProfile ? await this.onProfile(link) : "Profiles aren't set up here.");
      return;
    }
    if (text === "/pause" || text === "/resume" || text === "/queue") {
      await this.tg.sendMessage(this.ownerChatId, this.sendingCommand(text));
      return;
    }
    if (text === "/cancel") {
      if (editing !== undefined) {
        this.store.setStatus(editing, "pending");
        this.store.logEvent(editing, "edit_cancelled");
      }
      await this.tg.sendMessage(this.ownerChatId, editing !== undefined ? "Edit cancelled." : "Nothing to cancel.");
      return;
    }
    if (editing === undefined) {
      await this.tg.sendMessage(this.ownerChatId, "Nothing is waiting for edits. Tap ✏️ Edit on a lead first.");
      return;
    }
    await this.revise(editing, text);
  }

  private async queueLead(leadId: number): Promise<void> {
    const lead = this.store.getLead(leadId)!;
    const jobs = this.sending!.enqueueLead(lead);
    this.store.logEvent(lead.id, "queued", jobs.map((j) => j.kind).join(","));
    const label = { comment: "the comment", connect: "a connection request", dm: "the DM once they accept" } as const;
    const steps = jobs.map((j) => label[j.kind]).join(", then ");
    const noConnect = jobs.length === 1 ? " (no personal profile link, so no connection request or DM)" : "";
    await this.closeCard(lead.id, `✅ <b>Approved.</b> Your Chrome will post ${steps}${noConnect}.`);
    if (this.sending!.isPaused()) await this.tg.sendMessage(this.ownerChatId, "⏸ Sending is paused, so this goes out after /resume.");
    const autoDm = jobs.some((j) => j.kind === "dm");
    await this.tg.sendMessage(
      this.ownerChatId,
      autoDm
        ? `✉️ This DM goes to ${lead.post.authorName} automatically once they accept 👇`
        : `✉️ DM for ${lead.post.authorName}. Send it by hand if you connect 👇`,
    );
    await this.tg.sendMessage(this.ownerChatId, lead.draft.dm);
  }

  private sendingCommand(cmd: string): string {
    if (!this.sending) return "The Chrome sender isn't set up (no SENDER_API_TOKEN in .env).";
    if (cmd === "/pause") {
      this.sending.setPaused(true);
      return "⏸ Sending paused. Nothing will be posted until /resume.";
    }
    if (cmd === "/resume") {
      this.sending.setPaused(false);
      return "▶️ Sending resumed.";
    }
    const s = this.sending.summary();
    return [
      `📋 ${s.queued} action${s.queued === 1 ? "" : "s"} waiting${s.paused ? " (⏸ paused)" : ""}.`,
      ...(s.waitingForAccept ? [`✉️ ${s.waitingForAccept} DM${s.waitingForAccept === 1 ? "" : "s"} waiting for a connection to be accepted.`] : []),
      `Last 24h: ${s.sentToday.comment}/${s.limits.perDay.comment} comments, ${s.sentToday.connect}/${s.limits.perDay.connect} connection requests, ${s.sentToday.dm}/${s.limits.perDay.dm} DMs.`,
    ].join("\n");
  }

  /** Reports what the Chrome sender did. Verification and weekly-limit problems pause all sending. */
  async sendResult(job: SendJob, info: ResultInfo): Promise<void> {
    const lead = this.store.getLead(job.leadId);
    const name = lead?.post.authorName ?? "the author";
    const what = job.kind === "comment" ? `comment on ${name}'s post` : job.kind === "connect" ? `connection request to ${name}` : `DM to ${name}`;
    const detail = info.detail ? ` (${info.detail})` : "";
    const open = [[{ text: job.kind === "comment" ? "Open post" : "Open profile", url: job.targetUrl }]];

    if (info.dryRun) {
      this.store.logEvent(job.leadId, "dry_run", `${job.kind}${detail}`);
      await this.notify(
        `🧪 Dry run OK for the ${what}${detail}. Nothing was posted.\n⏸ Sending is paused: turn dry run off in the extension, then /resume.`,
      );
      return;
    }
    if (job.status === "sent") {
      this.store.logEvent(job.leadId, `sent_${job.kind}`, info.detail);
      await this.notify(`✅ Done: ${what}${detail}.`);
      return;
    }

    const err = job.error ?? "unknown error";
    this.store.logEvent(job.leadId, "send_failed", `${job.kind}: ${err}`);
    if (job.kind === "dm" && /^NOT_ACCEPTED\b/.test(err)) {
      const days = this.sending?.limitsInfo().dmMaxWaitDays ?? 14;
      await this.notify(`⌛ ${name} hasn't accepted your connection request in ${days} days, so the DM won't be sent.`);
      return;
    }
    const stop = /^(CHECKPOINT|LIMIT)\b/.test(err);
    if (stop) this.sending?.setPaused(true);
    const lines = [`⚠️ Couldn't send the ${what}: ${err}`];
    if (stop) lines.push("⏸ All sending is paused. Sort it out in Chrome, then /resume.");
    if (/^UNCONFIRMED\b/.test(err)) lines.push("It may have gone through: check before doing it by hand.");
    else if (job.kind === "comment") lines.push("Post it by hand (text below).");
    else if (job.kind === "dm") lines.push("Send it by hand (text below).");
    const cancelled = this.sending?.jobsForLead(job.leadId).filter((j) => j.id > job.id && j.status === "cancelled").map((j) => j.kind) ?? [];
    if (cancelled.includes("connect")) lines.push("The connection request was cancelled too.");
    if (cancelled.includes("dm")) lines.push("The automatic DM was cancelled too.");
    await this.tg.sendMessage(this.ownerChatId, lines.join("\n"), { buttons: open });
    if ((job.kind === "comment" || job.kind === "dm") && !/^UNCONFIRMED\b/.test(err)) await this.tg.sendMessage(this.ownerChatId, job.text);
  }

  private async revise(leadId: number, instruction: string): Promise<void> {
    const lead = this.store.getLead(leadId)!;
    await this.tg.sendMessage(this.ownerChatId, "Rewriting…");
    try {
      const draft = await reviseDraft(this.deps, lead.post, lead.score, lead.draft, instruction);
      const version = this.store.addDraft(leadId, draft, instruction);
      this.store.setStatus(leadId, "pending");
      this.store.logEvent(leadId, "revised", JSON.stringify({ version, instruction }));
      await this.closeCard(leadId, "✏️ <i>Revised. See the new version below.</i>");
      await this.sendLead(leadId);
    } catch (err) {
      this.store.setStatus(leadId, "pending");
      this.store.logEvent(leadId, "revise_failed", String(err));
      const why =
        err instanceof SpendCapReachedError
          ? "The Claude monthly cap is reached, so I can't rewrite until next month."
          : "Claude couldn't rewrite it this time. Try again, or approve the current version.";
      await this.tg.sendMessage(this.ownerChatId, `⚠️ ${why}`);
    }
  }
}
