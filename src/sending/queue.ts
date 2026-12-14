import type { DatabaseSync } from "node:sqlite";
import type { AppState } from "../db.js";
import { isPersonUrl } from "../leads/post.js";
import type { Lead } from "../leads/store.js";

export type JobKind = "comment" | "connect" | "dm";
export type JobStatus = "queued" | "claimed" | "sent" | "failed" | "cancelled" | "held";

export interface SendJob {
  id: number;
  leadId: number;
  kind: JobKind;
  targetUrl: string;
  text: string;
  status: JobStatus;
  attempts: number;
  error: string | null;
}

export interface SendLimits {
  /** Max actions of each kind in any rolling 24 hours. */
  perDay: Record<JobKind, number>;
  /** Minimum minutes between any two actions. */
  minGapMinutes: number;
  /** Minutes after the comment before the connection request. */
  connectDelayMinutes: number;
  /** A claimed job not reported back within this many minutes goes back to the queue (or fails). */
  claimTimeoutMinutes: number;
  maxAttempts: number;
  /** Hours after the connection request before the first check for acceptance. */
  dmFirstCheckHours: number;
  /** Hours between later acceptance checks. */
  dmRecheckHours: number;
  /** Days to wait for acceptance before dropping the DM. */
  dmMaxWaitDays: number;
}

export const DEFAULT_LIMITS: SendLimits = {
  perDay: { comment: 15, connect: 10, dm: 15 },
  // No forced gap (the user's choice, 2026-12-10: volume is low, so approved actions go out together).
  // The daily caps and one-at-a-time still apply.
  minGapMinutes: 0,
  connectDelayMinutes: 5,
  claimTimeoutMinutes: 10,
  maxAttempts: 2,
  dmFirstCheckHours: 2,
  dmRecheckHours: 3,
  dmMaxWaitDays: 14,
};

const PAUSED_KEY = "sending_paused";

interface JobRow {
  id: number;
  lead_id: number;
  kind: JobKind;
  target_url: string;
  text: string;
  status: JobStatus;
  attempts: number;
  error: string | null;
}

const toJob = (r: JobRow): SendJob => ({
  id: r.id,
  leadId: r.lead_id,
  kind: r.kind,
  targetUrl: r.target_url,
  text: r.text,
  status: r.status,
  attempts: r.attempts,
  error: r.error,
});

/**
 * The queue of LinkedIn actions the Chrome helper performs. Only approved leads are enqueued. Hands out one
 * job at a time, in order, within the daily caps and minimum spacing, and never while paused. A job that
 * depends on another (connect after comment) waits for it, and is cancelled if it fails.
 */
export class SendQueue {
  private office = false;

  constructor(
    private readonly db: DatabaseSync,
    private readonly state: AppState,
    private readonly limits: SendLimits = DEFAULT_LIMITS,
    private readonly now: () => Date = () => new Date(),
  ) {}

  /** Called before enabling the local controller. A prior process may have died after clicking Send. */
  enableOffice(): void {
    if (this.office) return;
    this.office = true;
    this.db.exec(`
      CREATE TABLE IF NOT EXISTS office_send_pauses (started_ms INTEGER NOT NULL, ended_ms INTEGER);
      UPDATE send_jobs SET status = 'held', error = 'Check whether this action completed before restart'
      WHERE status = 'claimed';
    `);
    this.setPaused(this.isPaused());
  }

  private iso(offsetMinutes = 0): string {
    return new Date(this.now().getTime() + offsetMinutes * 60_000).toISOString();
  }

  private insert(leadId: number, kind: JobKind, targetUrl: string, text: string, afterJobId: number | null, delayMin: number): number {
    const res = this.db
      .prepare(
        `INSERT INTO send_jobs (lead_id, kind, target_url, text, status, after_job_id, not_before, created_at)
         VALUES (?, ?, ?, ?, 'queued', ?, ?, ?)`,
      )
      .run(leadId, kind, targetUrl, text, afterJobId, this.iso(delayMin), this.iso());
    return Number(res.lastInsertRowid);
  }

  /**
   * Queues the comment; for people (not company pages) also a connection request a few minutes later, and
   * the DM, which waits until they accept (checked by the extension, see `defer`).
   */
  enqueueLead(lead: Lead): SendJob[] {
    const commentId = this.insert(lead.id, "comment", lead.post.url, lead.draft.comment, null, 0);
    if (isPersonUrl(lead.post.authorUrl)) {
      const connectId = this.insert(lead.id, "connect", lead.post.authorUrl, "", commentId, this.limits.connectDelayMinutes);
      const firstCheck = this.limits.connectDelayMinutes + this.limits.dmFirstCheckHours * 60;
      this.insert(lead.id, "dm", lead.post.authorUrl, lead.draft.dm, connectId, firstCheck);
    }
    return this.jobsForLead(lead.id);
  }

  /**
   * The DM's recipient hasn't accepted yet: check again later without using up an attempt. After
   * `dmMaxWaitDays` the DM fails with NOT_ACCEPTED. Returns the job and whether it expired.
   */
  defer(id: number): { job: SendJob | undefined; expired: boolean } {
    const row = this.db.prepare("SELECT * FROM send_jobs WHERE id = ?").get(id) as (JobRow & { created_at: string }) | undefined;
    if (!row || row.status !== "claimed") return { job: row && toJob(row), expired: false };
    const created = Date.parse(row.created_at);
    const now = this.now().getTime();
    const paused = this.office
      ? (this.db.prepare(`SELECT COALESCE(SUM(MAX(0, COALESCE(ended_ms, ?) - MAX(started_ms, ?))), 0) AS ms
          FROM office_send_pauses WHERE ended_ms IS NULL OR ended_ms > ?`).get(now, created, created) as { ms: number }).ms
      : 0;
    const ageDays = (now - created - paused) / 86_400_000;
    if (ageDays >= this.limits.dmMaxWaitDays) {
      return { job: this.finish(id, false, `NOT_ACCEPTED: no acceptance within ${this.limits.dmMaxWaitDays} days`), expired: true };
    }
    this.db
      .prepare("UPDATE send_jobs SET status = 'queued', claimed_at = NULL, attempts = MAX(attempts - 1, 0), not_before = ? WHERE id = ?")
      .run(this.iso(this.limits.dmRecheckHours * 60), id);
    return { job: this.get(id), expired: false };
  }

  jobsForLead(leadId: number): SendJob[] {
    const rows = this.db.prepare("SELECT * FROM send_jobs WHERE lead_id = ? ORDER BY id").all(leadId) as unknown as JobRow[];
    return rows.map(toJob);
  }

  get(id: number): SendJob | undefined {
    const row = this.db.prepare("SELECT * FROM send_jobs WHERE id = ?").get(id) as JobRow | undefined;
    return row && toJob(row);
  }

  isPaused(): boolean {
    return this.state.get(PAUSED_KEY) === "1";
  }

  setPaused(paused: boolean): void {
    if (!this.office) return this.state.set(PAUSED_KEY, paused ? "1" : "0");
    this.db.exec("SAVEPOINT send_pause");
    try {
      const now = this.now().getTime();
      const open = this.db.prepare("SELECT started_ms FROM office_send_pauses WHERE ended_ms IS NULL").get() as { started_ms: number } | undefined;
      if (paused && !open) this.db.prepare("INSERT INTO office_send_pauses(started_ms) VALUES (?)").run(now);
      if (!paused && open) {
        // Preserve the remaining wait, including jobs approved partway through the pause.
        const dms = this.db.prepare("SELECT id, created_at, not_before FROM send_jobs WHERE kind = 'dm' AND status IN ('queued', 'held', 'claimed')")
          .all() as { id: number; created_at: string; not_before: string }[];
        const update = this.db.prepare("UPDATE send_jobs SET not_before = ? WHERE id = ?");
        for (const dm of dms) {
          const start = Math.max(open.started_ms, Date.parse(dm.created_at));
          const due = Date.parse(dm.not_before);
          if (due > start && now > start) update.run(new Date(due + now - start).toISOString(), dm.id);
        }
        this.db.prepare("UPDATE office_send_pauses SET ended_ms = ? WHERE ended_ms IS NULL").run(now);
      }
      this.state.set(PAUSED_KEY, paused ? "1" : "0");
      this.db.exec("RELEASE send_pause");
    } catch (error) {
      this.db.exec("ROLLBACK TO send_pause; RELEASE send_pause");
      throw error;
    }
  }

  hold(id: number, reason: string): SendJob | undefined {
    this.db.prepare("UPDATE send_jobs SET status = 'held', error = ? WHERE id = ? AND status = 'claimed'").run(reason, id);
    return this.get(id);
  }

  heldJobs(): SendJob[] {
    if (!this.office) return [];
    this.reclaimStale();
    return (this.db.prepare("SELECT * FROM send_jobs WHERE status = 'held' ORDER BY id").all() as unknown as JobRow[]).map(toJob);
  }

  /** Owner confirms the outcome after checking LinkedIn. A retry requires a separate, explicit decision. */
  resolveHold(id: number, decision: "sent" | "retry" | "cancel"): boolean {
    if (!this.office || !["sent", "retry", "cancel"].includes(decision)) return false;
    const job = this.get(id);
    if (job?.status !== "held") return false;
    const status = decision === "retry" ? "queued" : decision === "sent" ? "sent" : "cancelled";
    this.db.exec("SAVEPOINT send_review");
    try {
      this.db.prepare("UPDATE send_jobs SET status = ?, error = NULL, claimed_at = NULL, finished_at = ? WHERE id = ?")
        .run(status, decision === "retry" ? null : this.iso(), id);
      if (decision === "cancel") this.cancelDependents(id);
      this.db.prepare("INSERT INTO lead_events (lead_id, at, action, detail) VALUES (?, ?, 'send_review', ?)")
        .run(job.leadId, this.iso(), `${job.kind} #${id}: ${decision}`);
      this.db.exec("RELEASE send_review");
    } catch (error) {
      this.db.exec("ROLLBACK TO send_review; RELEASE send_review");
      throw error;
    }
    return true;
  }

  private sentInLastDay(kind: JobKind): number {
    const { n } = this.db
      .prepare("SELECT COUNT(*) AS n FROM send_jobs WHERE kind = ? AND status = 'sent' AND finished_at >= ?")
      .get(kind, this.iso(-24 * 60)) as { n: number };
    return n;
  }

  private lastActionAt(): Date | undefined {
    const { t } = this.db
      .prepare("SELECT MAX(COALESCE(finished_at, claimed_at)) AS t FROM send_jobs WHERE claimed_at IS NOT NULL")
      .get() as { t: string | null };
    return t ? new Date(t) : undefined;
  }

  /** Hold uncertain office jobs for review. The legacy sender has its own retry policy. */
  private reclaimStale(): void {
    const stale = this.db
      .prepare("SELECT * FROM send_jobs WHERE status = 'claimed' AND claimed_at < ?")
      .all(this.iso(-this.limits.claimTimeoutMinutes)) as unknown as JobRow[];
    for (const j of stale) {
      if (this.office) this.hold(j.id, "No result from Chrome. Check LinkedIn before retrying.");
      else if (j.attempts >= this.limits.maxAttempts) this.finish(j.id, false, "No result from the Chrome helper");
      else this.db.prepare("UPDATE send_jobs SET status = 'queued', claimed_at = NULL WHERE id = ?").run(j.id);
    }
  }

  /** Why nothing can be sent right now, or undefined if a job may be claimed. */
  blockedReason(): string | undefined {
    if (this.isPaused()) return "paused";
    if (this.db.prepare("SELECT 1 FROM send_jobs WHERE status = 'claimed'").get()) return "another action in progress";
    const last = this.lastActionAt();
    if (last && this.now().getTime() - last.getTime() < this.limits.minGapMinutes * 60_000) return "spacing";
    return undefined;
  }

  /** Hands the next eligible job to the Chrome helper and marks it claimed. One at a time. */
  claimNext(): SendJob | undefined {
    this.reclaimStale();
    if (this.blockedReason()) return undefined;
    const candidates = this.db
      .prepare(
        `SELECT j.* FROM send_jobs j
         LEFT JOIN send_jobs dep ON dep.id = j.after_job_id
         WHERE j.status = 'queued' AND j.not_before <= ? AND (j.after_job_id IS NULL OR dep.status = 'sent')
         ORDER BY j.not_before, j.id`,
      )
      .all(this.iso()) as unknown as JobRow[];
    // An unresolved submission may have succeeded. Reserve capacity until the owner checks.
    const unresolved = this.office ? this.heldJobs() : [];
    const job = candidates.find((j) =>
      this.sentInLastDay(j.kind) + unresolved.filter(h => h.kind === j.kind).length < this.limits.perDay[j.kind]);
    if (!job) return undefined;
    this.db.prepare("UPDATE send_jobs SET status = 'claimed', claimed_at = ?, attempts = attempts + 1 WHERE id = ?").run(this.iso(), job.id);
    return this.get(job.id);
  }

  /** Records the helper's result. A failure cancels jobs that depended on this one. Returns the updated job. */
  finish(id: number, ok: boolean, error?: string): SendJob | undefined {
    const job = this.get(id);
    if (!job || (job.status !== "claimed" && job.status !== "queued")) return job;
    if (this.office && !ok && error && /^(UNCONFIRMED|NO_DIALOG|PAGE_ERROR)\b/.test(error)) return this.hold(id, error);
    this.db
      .prepare("UPDATE send_jobs SET status = ?, finished_at = ?, error = ? WHERE id = ?")
      .run(ok ? "sent" : "failed", this.iso(), ok ? null : (error ?? "unknown error"), id);
    if (!ok) this.cancelDependents(id);
    return this.get(id);
  }

  /** Cancels queued jobs that depend on this one, and the ones depending on those. */
  private cancelDependents(id: number): void {
    const deps = this.db.prepare("SELECT id FROM send_jobs WHERE after_job_id = ? AND status = 'queued'").all(id) as { id: number }[];
    for (const d of deps) {
      this.db.prepare("UPDATE send_jobs SET status = 'cancelled', finished_at = ? WHERE id = ?").run(this.iso(), d.id);
      this.cancelDependents(d.id);
    }
  }

  /** Puts a claimed job back in the queue without using up an attempt (after a dry run). */
  requeue(id: number): SendJob | undefined {
    this.db
      .prepare("UPDATE send_jobs SET status = 'queued', claimed_at = NULL, attempts = MAX(attempts - 1, 0) WHERE id = ? AND status = 'claimed'")
      .run(id);
    return this.get(id);
  }

  /** Cancels a lead's unsent jobs (e.g. when the user does it by hand). Returns how many were cancelled. */
  cancelLead(leadId: number): number {
    return Number(
      this.db
        .prepare("UPDATE send_jobs SET status = 'cancelled', finished_at = ? WHERE lead_id = ? AND status IN ('queued', 'claimed')")
        .run(this.iso(), leadId).changes,
    );
  }

  limitsInfo(): SendLimits {
    return this.limits;
  }

  /** Counts for /queue. */
  summary(): { queued: number; waitingForAccept: number; sentToday: Record<JobKind, number>; paused: boolean; limits: SendLimits } {
    const { w } = this.db
      .prepare(
        `SELECT COUNT(*) AS w FROM send_jobs j JOIN send_jobs dep ON dep.id = j.after_job_id
         WHERE j.kind = 'dm' AND j.status = 'queued' AND dep.status = 'sent'`,
      )
      .get() as { w: number };
    const { n } = this.db.prepare("SELECT COUNT(*) AS n FROM send_jobs WHERE status IN ('queued', 'claimed')").get() as { n: number };
    return {
      queued: n - w,
      waitingForAccept: w,
      sentToday: { comment: this.sentInLastDay("comment"), connect: this.sentInLastDay("connect"), dm: this.sentInLastDay("dm") },
      paused: this.isPaused(),
      limits: this.limits,
    };
  }
}
