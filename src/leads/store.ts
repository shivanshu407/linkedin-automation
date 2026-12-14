import type { DatabaseSync } from "node:sqlite";
import { DraftSchema, type Draft } from "../claude/drafter.js";
import { isProspect, PostScoreSchema, qualifies, type PostScore } from "../claude/scorer.js";
import type { LinkedInPost } from "./post.js";

export type LeadStatus = "pending" | "editing" | "approved" | "skipped";

export type Prospect = {
  text: string;
  url: string;
  postedAt: string;
} & ({ score: PostScore } | { score?: undefined; reason: string });

export type ReviewItem = Prospect & { reviewId: number; requested: boolean };

interface OpportunityRow {
  post_id: string;
  text: string;
  url: string;
  postedAt: string;
  score_json: string | null;
  reason: string | null;
  requested: number;
  review_id: number | null;
  dismissed: number;
  lead_id: number | null;
}

function cached<T>(value: string | null, schema: { safeParse(input: unknown): { data?: T } }): T | undefined {
  if (!value) return;
  try {
    return schema.safeParse(JSON.parse(value)).data;
  } catch {
    return;
  }
}

const latestScore = `(SELECT output_json FROM claude_calls WHERE subject_id = p.id AND purpose = 'score'
  AND output_json IS NOT NULL ORDER BY id DESC LIMIT 1)`;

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
  ) {
    // Separate stable numeric IDs keep callback data small even for long LinkedIn URNs.
    db.exec(`CREATE TABLE IF NOT EXISTS opportunities (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      post_id TEXT UNIQUE NOT NULL REFERENCES posts(id),
      reason TEXT,
      dismissed INTEGER NOT NULL DEFAULT 0,
      retry_at TEXT
    );
    CREATE INDEX IF NOT EXISTS opportunity_retries ON opportunities(retry_at) WHERE retry_at IS NOT NULL;`);
  }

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

  /** Haiku can identify a potential need without paying for an Opus score. */
  saveOpportunity(post: LinkedInPost, reason: string): void {
    this.savePost(post);
    this.db.prepare("INSERT OR IGNORE INTO opportunities (post_id, reason) VALUES (?, ?)").run(post.id,
      reason.trim() || "Potential business need. Check the post for details.");
  }

  recentProspects(): Prospect[] {
    return this.prospectMatches(0, false).slice(0, 5);
  }

  private prospectMatches(after: number, office: boolean) {
    const since = new Date(this.now().getTime() - 72 * 3_600_000).toISOString();
    const rows = this.db.prepare(
      `SELECT p.id AS post_id, p.text, p.url, COALESCE(p.posted_at, p.first_seen) AS postedAt,
              ${latestScore} AS score_json, o.id AS review_id, o.reason, o.dismissed,
              o.retry_at IS NOT NULL AS requested, l.id AS lead_id
       FROM posts p LEFT JOIN opportunities o ON o.post_id = p.id LEFT JOIN leads l ON l.post_id = p.id
       WHERE (julianday(COALESCE(p.posted_at, p.first_seen)) >= julianday(?) OR o.retry_at IS NOT NULL)
         AND (o.id IS NOT NULL OR EXISTS (SELECT 1 FROM claude_calls WHERE subject_id = p.id AND purpose = 'score'))
       ORDER BY julianday(postedAt) DESC, p.rowid DESC`,
    ).iterate(since) as Iterable<OpportunityRow>;
    const matches: (Prospect & { postId: string; reviewId: number | null; requested: boolean })[] = [];
    const seen = new Set<string>();
    let reached = !after;
    for (const row of rows) {
      const { text, url, postedAt, review_id } = row;
      const key = text.trim().replace(/\s+/g, " ").toLowerCase();
      const show = reached;
      if (review_id === after) reached = true;
      if (row.dismissed || row.lead_id) continue;
      if (seen.has(key) || !/^https:\/\/(?:[a-z]+\.)?linkedin\.com\/(?:posts|feed\/update)\/[^"<>\s]+$/i.test(url)) continue;
      const score = cached(row.score_json, PostScoreSchema);
      // A qualifying score can appear while the automatic workflow is still drafting.
      if (!row.reason && (!score || (office && qualifies(score)) || !isProspect(score, text))) continue;
      seen.add(key);
      if (!show) continue;
      matches.push({
        text, url, postedAt, postId: row.post_id, reviewId: review_id, requested: Boolean(row.requested),
        ...(score ? { score } : { reason: row.reason! }),
      });
      if (matches.length === 6) break;
    }
    return matches;
  }

  /** A cursor keeps page boundaries stable when an earlier post gets dismissed or promoted. */
  prospectPage(after = 0): { items: ReviewItem[]; more: boolean } {
    const matches = this.prospectMatches(after, true);
    return {
      more: matches.length > 5,
      items: matches.slice(0, 5).map(({ postId, reviewId, ...item }) => ({
        ...item,
        reviewId: reviewId ?? Number(this.db.prepare("INSERT INTO opportunities (post_id) VALUES (?)").run(postId).lastInsertRowid),
      })),
    };
  }

  dismissProspect(id: number): boolean {
    return this.db.prepare(`UPDATE opportunities SET dismissed = 1 WHERE id = ? AND dismissed = 0
      AND retry_at IS NULL AND NOT EXISTS (SELECT 1 FROM leads WHERE post_id = opportunities.post_id)`).run(id).changes === 1;
  }

  /** Persist the owner request before starting a paid call. Incomplete requests survive restarts. */
  requestPromotion(id: number): boolean {
    return this.db.prepare(`UPDATE opportunities SET retry_at = ? WHERE id = ? AND dismissed = 0
      AND NOT EXISTS (SELECT 1 FROM leads WHERE post_id = opportunities.post_id)`).run(this.ts(), id).changes === 1;
  }

  pendingPromotion(): number | undefined {
    const row = this.db.prepare("SELECT id FROM opportunities WHERE retry_at <= ? ORDER BY retry_at, id LIMIT 1")
      .get(this.ts()) as { id: number } | undefined;
    return row?.id;
  }

  finishPromotion(id: number, retryInMs?: number): void {
    const retry = retryInMs ? new Date(this.now().getTime() + retryInMs).toISOString() : null;
    this.db.prepare("UPDATE opportunities SET retry_at = ? WHERE id = ?").run(retry, id);
  }

  promotion(id: number) {
    const row = this.db.prepare(`SELECT p.id AS post_id, p.*, l.id AS lead_id, ${latestScore} AS score_json,
        (SELECT output_json FROM claude_calls WHERE subject_id = p.id AND purpose = 'draft'
         AND output_json IS NOT NULL ORDER BY id DESC LIMIT 1) AS draft_json
      FROM opportunities o JOIN posts p ON p.id = o.post_id LEFT JOIN leads l ON l.post_id = p.id
      WHERE o.id = ? AND o.dismissed = 0`).get(id) as (LeadRow & { lead_id: number | null; draft_json: string | null }) | undefined;
    if (!row) return;
    return {
      post: postFromRow(row),
      leadId: row.lead_id,
      score: cached(row.score_json, PostScoreSchema),
      draft: cached(row.draft_json, DraftSchema),
    };
  }

  /** Creates a lead for a post that qualified, with Claude's first draft as version 1. */
  createLead(post: LinkedInPost, score: PostScore, draft: Draft): number {
    return this.transaction(() => {
      this.savePost(post);
      const res = this.db
        .prepare("INSERT INTO leads (post_id, score_json, status, created_at) VALUES (?, ?, 'pending', ?)")
        .run(post.id, JSON.stringify(score), this.ts());
      const leadId = Number(res.lastInsertRowid);
      this.addDraft(leadId, draft, null);
      this.logEvent(leadId, "created");
      return leadId;
    });
  }

  /** Save each review decision and its dependent rows before answering Telegram. */
  transaction<T>(write: () => T): T {
    this.db.exec("SAVEPOINT lead_review");
    try {
      const result = write();
      this.db.exec("RELEASE lead_review");
      return result;
    } catch (error) {
      this.db.exec("ROLLBACK TO lead_review; RELEASE lead_review");
      throw error;
    }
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
      post: postFromRow(row),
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

function postFromRow(row: LeadRow): LinkedInPost {
  return {
    id: row.post_id,
    url: row.url,
    text: row.text,
    authorName: row.author_name,
    authorHeadline: row.author_headline ?? undefined,
    authorLocation: row.author_location ?? undefined,
    postedAt: row.posted_at ?? undefined,
    searchRegion: row.search_region ?? undefined,
    authorUrl: row.author_url ?? undefined,
  };
}
