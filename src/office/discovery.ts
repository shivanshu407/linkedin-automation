import { randomUUID } from "node:crypto";
import type { DatabaseSync } from "node:sqlite";
import { z } from "zod";
import { AppState } from "../db.js";
import { cleanLinkedInUrl } from "../leads/post.js";
import type { LeadStore } from "../leads/store.js";

export const WINDOW = 30 * 60_000;
export const TARGET = 500;
const DAY = 24 * 60 * 60_000;
const TIMEOUT = 90_000;
const ACTIVITY = /(?:urn:li:activity:|activity-)(\d{12,22})(?:[/?#-]|$)/;
const Result = z.discriminatedUnion("status", [
  z.object({ status: z.literal("ok"), posts: z.array(z.object({
    url: z.string().max(2048).regex(/^https:\/\/www\.linkedin\.com\/(?:feed\/update\/urn:li:activity:\d+|posts\/[\w%-]+)\/?$/).refine(s => ACTIVITY.test(s)),
    text: z.string().trim().min(1).max(15000),
    authorName: z.string().trim().min(1).max(300),
    authorHeadline: z.string().max(600).optional(),
    authorUrl: z.string().max(2048).optional(),
    postedAt: z.string().datetime().optional(),
  })).max(100) }),
  z.object({ status: z.enum(["verification", "limit", "unavailable", "incomplete"]) }),
]);

export function atomic<T>(db: DatabaseSync, fn: () => T) {
  db.exec("BEGIN IMMEDIATE");
  try {
    const value = fn();
    db.exec("COMMIT");
    return value;
  } catch (e) {
    db.exec("ROLLBACK");
    throw e;
  }
}

type Query = {query: string; category: string};
type Attempt = {id: string; query: string; category: string; started: number; wide: number};

export class Discovery {
  private state: AppState;
  constructor(private db: DatabaseSync, private store: LeadStore, queries: Query[],
    private controls: { stopped(): boolean; hold(reason: string): void }, private now: () => number = Date.now) {
    this.state = new AppState(db);
    db.exec(`
      CREATE TABLE IF NOT EXISTS office_queries (
        query TEXT PRIMARY KEY, category TEXT NOT NULL, position INTEGER NOT NULL,
        covered INTEGER, wide_at INTEGER, attempted INTEGER, enabled INTEGER DEFAULT 1
      );
      CREATE TABLE IF NOT EXISTS office_attempts (
        id TEXT PRIMARY KEY, query TEXT NOT NULL, category TEXT NOT NULL, started INTEGER NOT NULL,
        wide INTEGER NOT NULL, result TEXT, finished INTEGER
      );
      CREATE INDEX IF NOT EXISTS office_started ON office_attempts(started);
      CREATE TABLE IF NOT EXISTS office_matches (
        post_id TEXT NOT NULL, query TEXT NOT NULL, seen INTEGER NOT NULL, PRIMARY KEY(post_id,query)
      );
      CREATE INDEX IF NOT EXISTS office_seen ON office_matches(seen);
      CREATE TABLE IF NOT EXISTS office_reviews (
        post_id TEXT PRIMARY KEY REFERENCES posts(id), received INTEGER NOT NULL, stage TEXT NOT NULL,
        retry_at INTEGER DEFAULT 0, category TEXT NOT NULL, problem TEXT, tries INTEGER DEFAULT 0
      );
      CREATE INDEX IF NOT EXISTS office_pending ON office_reviews(stage,retry_at);
      CREATE INDEX IF NOT EXISTS office_calls ON claude_calls(subject_id,purpose);
      CREATE TABLE IF NOT EXISTS office_activities (activity TEXT PRIMARY KEY, post_id TEXT NOT NULL);
    `);
    atomic(db, () => {
      db.exec("UPDATE office_queries SET enabled=0");
      const upsert = db.prepare(`INSERT INTO office_queries(query,category,position) VALUES (?,?,?)
        ON CONFLICT(query) DO UPDATE SET category=excluded.category,position=excluded.position,enabled=1`);
      queries.forEach((q, i) => upsert.run(q.query,q.category,i));
      // Imported posts may have an opaque provider ID or a full URN.
      const alias = db.prepare("INSERT OR IGNORE INTO office_activities VALUES (?,?)");
      for (const row of db.prepare("SELECT id,url FROM posts WHERE rowid>?").iterate(Number(this.state.get("office.indexed") ?? 0))) {
        const activity = String(row.url).match(ACTIVITY)?.[1];
        if (activity) alias.run(activity, String(row.id));
      }
      this.state.set("office.indexed",String(db.prepare("SELECT coalesce(max(rowid),0) AS n FROM posts").get()!.n));
    });
  }

  requestSearch() {
    if (this.controls.stopped()) return "Work is stopped.";
    if (this.count().attempts >= TARGET) return "The search allowance is in use. The queue will continue as capacity opens.";
    // A manual request may bring forward one completed query, never an entire second batch.
    this.state.set("office.manual","1");
    return "One search queued in the current allowance. Check /status for progress.";
  }

  claim() {
    if (this.controls.stopped()) return;
    const now = this.now();
    const last = this.db.prepare("SELECT started,result FROM office_attempts ORDER BY started DESC LIMIT 1").get();
    if (last && last.result === null) {
      if (now - Number(last.started) < TIMEOUT) return;
      this.db.prepare("UPDATE office_attempts SET result='timeout',finished=? WHERE result IS NULL").run(now);
    }
    if (last && now - Number(last.started) < WINDOW / TARGET) return;
    if (this.count().attempts >= TARGET) return;
    const manual = this.state.get("office.manual") === "1";
    const row = this.db.prepare(`SELECT * FROM office_queries WHERE enabled=1
      AND (covered IS NULL OR covered<=?) AND (attempted IS NULL OR attempted<=? OR covered=attempted)
      ORDER BY covered IS NOT NULL, covered, attempted IS NOT NULL, attempted, position LIMIT 1`)
      .get(manual ? now : now-WINDOW, now-60_000);
    if (!row) return;
    const wide = row.wide_at == null || now - Number(row.wide_at) >= DAY / 4;
    const since = Math.max(0, wide ? Math.min(now-DAY, Number(row.covered ?? now)-300_000) : Number(row.covered)-300_000);
    const id = randomUUID();
    atomic(this.db, () => {
      this.db.prepare("INSERT INTO office_attempts(id,query,category,started,wide) VALUES(?,?,?,?,?)")
        .run(id,String(row.query),String(row.category),now,Number(wide));
      this.db.prepare("UPDATE office_queries SET attempted=? WHERE query=?").run(now,String(row.query));
      if (manual) this.state.set("office.manual","0");
    });
    return {id, query: String(row.query), since: new Date(since).toISOString(), wide};
  }

  finish(id: string, raw: unknown) {
    const run = this.db.prepare("SELECT * FROM office_attempts WHERE id=? AND result IS NULL").get(id) as Attempt | undefined;
    if (!run) return false;
    const parsed = Result.safeParse(raw);
    const data = parsed.success ? parsed.data : {status:"incomplete" as const};
    const now = this.now();
    atomic(this.db, () => {
      this.db.prepare("UPDATE office_attempts SET result=?,finished=? WHERE id=?").run(data.status,now,id);
      if (data.status !== "ok") return;
      for (const item of data.posts) {
        const activity = item.url.match(ACTIVITY)![1]!;
        const urn = `urn:li:activity:${activity}`;
        const existing = this.db.prepare("SELECT post_id FROM office_activities WHERE activity=?").get(activity);
        const postId = existing ? String(existing.post_id) : this.store.hasPost(activity) ? activity : urn;
        const post = {...item, id:postId, authorUrl:cleanLinkedInUrl(item.authorUrl)};
        if (this.store.savePost(post)) {
          this.db.prepare("INSERT INTO office_reviews(post_id,received,stage,category) VALUES(?,?,'filter',?)")
            .run(postId,now,run.category);
        }
        this.db.prepare("INSERT OR IGNORE INTO office_activities VALUES (?,?)").run(activity,postId);
        this.db.prepare("INSERT OR IGNORE INTO office_matches VALUES(?,?,?)").run(postId,run.query,now);
      }
      this.db.prepare("UPDATE office_queries SET covered=?,wide_at=CASE WHEN ? THEN ? ELSE wide_at END WHERE query=?")
        .run(run.started,run.wide,run.started,run.query);
    });
    if (data.status === "verification" || data.status === "limit") {
      this.controls.hold("LinkedIn requires attention. Resolve the sign-in, verification or account limit before pressing Start.");
    } else if (data.status !== "ok") {
      const recent = this.db.prepare("SELECT result FROM office_attempts ORDER BY started DESC LIMIT 3").all();
      if (recent.length === 3 && recent.every(a => a.result !== "ok")) {
        this.controls.hold("Three searches could not be verified. Check the Chrome session and search layout before resuming.");
      }
    }
    return true;
  }

  count() {
    return this.db.prepare(`SELECT count(*) attempts, count(DISTINCT CASE WHEN result='ok' THEN query END) completed
      FROM office_attempts WHERE started>?`).get(this.now()-WINDOW) as {attempts:number;completed:number};
  }

  stats() {
    const since = this.now()-7*DAY;
    return this.db.prepare(`WITH activity AS (
      SELECT category,count(*) searches FROM office_attempts WHERE result='ok' AND started>? GROUP BY category
    ), totals AS (
      SELECT r.category,count(*) posts,count(CASE WHEN l.status='approved' THEN 1 END) approved FROM office_reviews r
      LEFT JOIN leads l ON l.post_id=r.post_id WHERE r.received>? GROUP BY r.category
    ) SELECT a.category,searches,coalesce(posts,0) posts,coalesce(approved,0) approved
      FROM activity a LEFT JOIN totals t ON a.category=t.category ORDER BY searches DESC`).all(since,since);
  }
}
