import { reviseDraft } from "../claude/drafter.js";
import { SpendCapReachedError } from "../claude/spend-cap.js";
import type { ClaudeDeps } from "../claude/structured-call.js";
import type { LeadStore } from "../leads/store.js";
import type { TelegramPort, TgMessage, TgUpdate } from "./api.js";
import { escapeHtml, leadButtons, leadCardText, parseCallback } from "./card.js";

const HELP =
  "I send you LinkedIn leads with a drafted comment and DM.\n" +
  "✅ Approve: I send the final text, ready to copy.\n" +
  "🚫 Don't respond: the lead is closed.\n" +
  "✏️ Edit: type what to change and I rewrite it.\n" +
  "/cancel stops an edit.\n" +
  "/search runs a LinkedIn search now instead of waiting for the schedule.\n" +
  "/profile <linkedin.com/in/... link> reads that account so drafts sound like its owner. /profile alone shows the current one.";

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
    const text = msg.text.trim();
    const editing = this.store.editingLead();

    if (text === "/start" || text === "/help") {
      await this.tg.sendMessage(this.ownerChatId, HELP);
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
