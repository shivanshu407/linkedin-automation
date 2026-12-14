import type { DatabaseSync } from "node:sqlite";
import { DraftSchema, draftReply } from "../claude/drafter.js";
import { triagePost, TriageSchema } from "../claude/gate.js";
import { paceAllowanceUsd } from "../claude/pacing.js";
import { scorePost, qualifies, PostScoreSchema, isProspect } from "../claude/scorer.js";
import { SpendCapReachedError } from "../claude/spend-cap.js";
import type { ClaudeDeps } from "../claude/structured-call.js";
import type { LeadStore } from "../leads/store.js";
import type { LinkedInPost } from "../leads/post.js";
import { hasProjectBudget, prefilter } from "../leads/prefilter.js";
import { atomic } from "./discovery.js";

type Pending = LinkedInPost & {stage: string; tries: number};

/** One durable stage at a time. Never mistake a row in posts for a completed review. */
export class Reviews {
  private busy = false;
  constructor(private db: DatabaseSync, private store: LeadStore, private deps: ClaudeDeps,
    private sendLead: (id: number) => Promise<void>, private now: () => Date = () => new Date()) {}

  async step() {
    if (this.busy || this.deps.paused?.()) return false;
    const now = this.now();
    const paced = this.deps.cap.spentThisMonth() >= paceAllowanceUsd(this.deps.cap.capUsd, now);
    const row = this.db.prepare(`SELECT p.id,p.text,p.url,p.author_name AS authorName,
      p.author_headline AS authorHeadline,p.author_location AS authorLocation,p.author_url AS authorUrl,
      p.posted_at AS postedAt,p.search_region AS searchRegion,r.stage,r.tries
      FROM office_reviews r JOIN posts p ON p.id=r.post_id
      WHERE r.retry_at<=? AND (stage IN ('filter','notify') OR (?=0 AND stage IN ('gate','score','draft')))
      ORDER BY CASE stage WHEN 'notify' THEN 0 WHEN 'draft' THEN 1 WHEN 'score' THEN 2 ELSE 3 END,received,r.rowid LIMIT 1`)
      .get(now.getTime(), Number(paced)) as Pending | undefined;
    if (!row) return false;
    this.busy = true;
    const {stage, tries, ...post} = row;
    const move = (next: string) => this.db.prepare(
      "UPDATE office_reviews SET stage=?, retry_at=0, tries=0, problem=NULL WHERE post_id=?"
    ).run(next,post.id);
    const saved = (purpose: string) => {
      const record = this.db.prepare(`SELECT output_json FROM claude_calls WHERE subject_id=? AND purpose=?
        AND output_json IS NOT NULL ORDER BY id DESC LIMIT 1`).get(post.id,purpose);
      return record && JSON.parse(String(record.output_json));
    };
    try {
      if (stage === "filter") {
        move(!prefilter(post).pass ? "excluded" : hasProjectBudget(post.text) ? "score" : "gate");
      } else if (stage === "gate") {
        const verdict = TriageSchema.safeParse(saved("gate")).data ?? await triagePost(this.deps,post);
        atomic(this.db, () => {
          if (verdict.decision === "opportunity") this.store.saveOpportunity(post,verdict.reason);
          move(verdict.decision === "buyer" ? "score" : verdict.decision);
        });
      } else if (stage === "score") {
        const score = PostScoreSchema.safeParse(saved("score")).data ?? await scorePost(this.deps,post);
        move(qualifies(score) ? "draft" : isProspect(score,post.text) ? "opportunity" : "rejected");
      } else if (stage === "draft") {
        const score = PostScoreSchema.parse(saved("score"));
        const draft = DraftSchema.safeParse(saved("draft")).data ?? await draftReply(this.deps,post,score);
        atomic(this.db, () => {
          if (!this.db.prepare("SELECT 1 FROM leads WHERE post_id=?").get(post.id)) this.store.createLead(post,score,draft);
          move("notify");
        });
      } else {
        const lead = this.db.prepare("SELECT id,tg_message_id,status FROM leads WHERE post_id=?").get(post.id)!;
        if (lead.tg_message_id === null && lead.status === "pending") await this.sendLead(Number(lead.id));
        move("done");
      }
    } catch (e) {
      const budget = e instanceof SpendCapReachedError;
      const delay = budget ? 3600_000 : Math.min(3600_000, 30_000 * 2 ** Math.min(tries,7));
      this.db.prepare("UPDATE office_reviews SET problem=?,tries=tries+1,retry_at=? WHERE post_id=?")
        .run(budget ? "Monthly Claude budget reached" : `Retry pending at ${stage}`,now.getTime()+delay,post.id);
    } finally {
      this.busy = false;
    }
    return true;
  }
}
