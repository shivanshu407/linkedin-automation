import type { DatabaseSync } from "node:sqlite";
import type { Draft } from "../claude/drafter.js";
import { isProspect, PostScoreSchema, type PostScore } from "../claude/scorer.js";
import type { LinkedInPost } from "./post.js";

export type LeadStatus = "pending" | "editing" | "approved" | "skipped";

export interface Prospect {
  text: string;
  url: string;
  postedAt: string;
  score: PostScore;
}

export interface Lead {
  id: number;
  post: LinkedInPost;
  score: PostScore;
  status: LeadStatus;
  tgMessageId: number | null;
  draft: Draft & { version: number };
}

interface LeadRow {
  id: number;
  status: LeadStatus;
  tg_message_id: number | null;
  score_json: string;
  post_id: string;
  url: string;
  text: string;
  author_name: string;
  author_headline: string | null;
  author_location: string | null;
  posted_at: string | null;
  search_region: string | null;
  author_url: string | null;
}

export class LeadStore {
  constructor(
    private readonly db: DatabaseSync,
    private readonly now: () => Date = () => new Date(),
  ) {}

  private ts(): string {
    return this.now().toISOString();
  }

  /** Records a post. Returns false if we had already seen it. */
  savePost(post: LinkedInPost): boolean {
    const res = this.db
      .prepare(
        `INSERT OR IGNORE INTO posts (id, url, text, author_name, author_headline, author_location, posted_at, first_seen, search_region, author_url)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      )
      .run(post.id, post.url, post.text, post.authorName, post.authorHeadline ?? null,
        post.authorLocation ?? null, post.postedAt ?? null, this.ts(), post.searchRegion ?? null, post.authorUrl ?? null);
    return Number(res.changes) > 0;
  }

  /**
   * Un-marks a post that was saved but never reached Claude (e.g. the spend cap blocked it), so a later
   * cycle can still score it. A post that already became a lead is never removed.
   */
  forgetUnscoredPost(postId: string): void {
    this.db.prepare("DELETE FROM posts WHERE id = ? AND id NOT IN (SELECT post_id FROM leads)").run(postId);
  }

  hasPost(postId: string): boolean {
    return this.db.prepare("SELECT 1 FROM posts WHERE id = ?").get(postId) !== undefined;
  }

  activityLastDay(): { posts: number; leads: number } {
    const since = new Date(this.now().getTime() - 86_400_000).toISOString();
    return this.db.prepare(
      `SELECT (SELECT COUNT(*) FROM posts WHERE first_seen >= ?) AS posts,
              (SELECT COUNT(*) FROM leads WHERE created_at >= ?) AS leads`,
    ).get(since, since) as { posts: number; leads: number };
  }

  /** Read the latest full verdict for recent posts that have never entered the approval queue. */
  recentProspects(): Prospect[] {
    const since = new Date(this.now().getTime() - 72 * 3_600_000).toISOString();
    const rows = this.db.prepare(
      `SELECT p.text, p.url, COALESCE(p.posted_at, p.first_seen) AS postedAt, c.output_json
       FROM posts p JOIN claude_calls c ON c.id = (
         SELECT MAX(id) FROM claude_calls WHERE subject_id = p.id AND purpose = 'score' AND output_json IS NOT NULL
       )
       WHERE julianday(COALESCE(p.posted_at, p.first_seen)) >= julianday(?)
         AND NOT EXISTS (SELECT 1 FROM leads WHERE post_id = p.id)
       ORDER BY julianday(postedAt) DESC, c.id DESC`,
    ).iterate(since) as Iterable<{ text: string; url: string; postedAt: string; output_json: string }>;
    const prospects: Prospect[] = [];
    const seen = new Set<string>();
    for (const { text, url, postedAt, output_json } of rows) {
      const key = text.trim().replace(/\s+/g, " ").toLowerCase();
      if (seen.has(key) || !/^https:\/\/(?:[a-z]+\.)?linkedin\.com\/(?:posts|feed\/update)\/[^"<>\s]+$/i.test(url)) continue;
      const score = PostScoreSchema.safeParse(JSON.parse(output_json));
      if (!score.success || !isProspect(score.data, text)) continue;
      seen.add(key);
      prospects.push({ text, url, postedAt, score: score.data });
      if (prospects.length === 5) break;
    }
    return prospects;
  }

  /** Creates a lead for a post that qualified, with Claude's first draft as version 1. */
  createLead(post: LinkedInPost, score: PostScore, draft: Draft): number {
    this.savePost(post);
    const res = this.db
      .prepare("INSERT INTO leads (post_id, score_json, status, created_at) VALUES (?, ?, 'pending', ?)")
      .run(post.id, JSON.stringify(score), this.ts());
    const leadId = Number(res.lastInsertRowid);
    this.addDraft(leadId, draft, null);
    this.logEvent(leadId, "created");
    return leadId;
  }

  addDraft(leadId: number, draft: Draft, instruction: string | null): number {
    const { v } = this.db
      .prepare("SELECT COALESCE(MAX(version), 0) + 1 AS v FROM drafts WHERE lead_id = ?")
      .get(leadId) as { v: number };
    this.db
      .prepare("INSERT INTO drafts (lead_id, version, comment, dm, instruction, created_at) VALUES (?, ?, ?, ?, ?, ?)")
      .run(leadId, v, draft.comment, draft.dm, instruction, this.ts());
    return v;
  }

  getLead(leadId: number): Lead | undefined {
    const row = this.db
      .prepare(
        `SELECT l.id, l.status, l.tg_message_id, l.score_json, p.id AS post_id, p.url, p.text, p.author_name,
                p.author_headline, p.author_location, p.posted_at, p.search_region, p.author_url
         FROM leads l JOIN posts p ON p.id = l.post_id WHERE l.id = ?`,
      )
      .get(leadId) as LeadRow | undefined;
    if (!row) return undefined;
    const d = this.db
      .prepare("SELECT version, comment, dm FROM drafts WHERE lead_id = ? ORDER BY version DESC LIMIT 1")
      .get(leadId) as { version: number; comment: string; dm: string };
    return {
      id: row.id,
      status: row.status,
      tgMessageId: row.tg_message_id,
      score: JSON.parse(row.score_json) as PostScore,
      post: {
        id: row.post_id,
        url: row.url,
        text: row.text,
        authorName: row.author_name,
        authorHeadline: row.author_headline ?? undefined,
        authorLocation: row.author_location ?? undefined,
        postedAt: row.posted_at ?? undefined,
        searchRegion: row.search_region ?? undefined,
        authorUrl: row.author_url ?? undefined,
      },
      draft: { version: d.version, comment: d.comment, dm: d.dm },
    };
  }

  setStatus(leadId: number, status: LeadStatus): void {
    const decided = status === "approved" || status === "skipped" ? this.ts() : null;
    this.db.prepare("UPDATE leads SET status = ?, decided_at = COALESCE(?, decided_at) WHERE id = ?").run(status, decided, leadId);
  }

  setMessageId(leadId: number, messageId: number): void {
    this.db.prepare("UPDATE leads SET tg_message_id = ? WHERE id = ?").run(messageId, leadId);
  }

  /** The lead currently waiting for the user to type edit instructions, if any. */
  editingLead(): number | undefined {
    const row = this.db
      .prepare("SELECT id FROM leads WHERE status = 'editing' ORDER BY id DESC LIMIT 1")
      .get() as { id: number } | undefined;
    return row?.id;
  }

  logEvent(leadId: number, action: string, detail?: string): void {
    this.db
      .prepare("INSERT INTO lead_events (lead_id, at, action, detail) VALUES (?, ?, ?, ?)")
      .run(leadId, this.ts(), action, detail ?? null);
  }

  events(leadId: number): { action: string; detail: string | null }[] {
    return this.db
      .prepare("SELECT action, detail FROM lead_events WHERE lead_id = ? ORDER BY id")
      .all(leadId) as unknown as { action: string; detail: string | null }[];
  }
}
