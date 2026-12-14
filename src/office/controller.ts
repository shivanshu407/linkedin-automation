import type { DatabaseSync } from "node:sqlite";
import { AppState } from "../db.js";
import { SendQueue } from "../sending/queue.js";
import { LeadStore } from "../leads/store.js";
import { paceAllowanceUsd } from "../claude/pacing.js";
import { Discovery, TARGET, atomic } from "./discovery.js";

export class Office {
  readonly state: AppState;
  readonly queue: SendQueue;
  readonly discovery: Discovery;
  private browserAt = -Infinity;
  private senderAt = -Infinity;
  telegram = false;
  backup = "Backup not configured";
  notify?: (message:string) => Promise<void>;

  constructor(readonly db: DatabaseSync, readonly mode: "pilot" | "live", readonly store: LeadStore,
    queries: {query:string;category:string}[], private cap: number, private now: () => number = Date.now) {
    this.state = new AppState(db);
    this.queue = new SendQueue(db,this.state,undefined,() => new Date(now()));
    this.queue.enableOffice();
    this.queue.setPaused(this.state.get("office.mode") !== "running" || !!this.state.get("office.hold"));
    this.discovery = new Discovery(db,store,queries,this,now);
  }

  heartbeat() { this.senderAt = this.now(); }
  browserSeen() { this.browserAt = this.now(); }
  stopped() {
    return this.state.get("office.mode") !== "running" || this.queue.isPaused() ||
      !!this.state.get("office.hold") || (this.mode === "live" && !this.telegram);
  }

  start() {
    if (this.mode === "live" && !this.telegram) return "Waiting for Telegram to reconnect before starting.";
    atomic(this.db, () => {
      this.queue.setPaused(false);
      this.state.set("office.hold","");
      this.state.set("office.mode","running");
    });
    return "Started. Searches and approved outreach resume when Chrome is connected.";
  }
  stop() {
    atomic(this.db, () => {
      this.state.set("office.mode","stopped");
      this.queue.setPaused(true);
    });
  }
  hold(reason: string) {
    if (this.state.get("office.hold")) return;
    atomic(this.db, () => {
      this.state.set("office.hold",reason);
      this.queue.setPaused(true);
    });
    void this.notify?.("Office workflow paused. "+reason).catch(() => {});
  }

  status() {
    const n = (sql:string, ...params:(number|string)[]) =>
      Number(this.db.prepare(sql).get(...params)!.n);
    const now = this.now(), day = now-86_400_000, since = new Date(day).toISOString();
    const spent = n("SELECT coalesce(sum(cost_usd),0) n FROM claude_spend WHERE month=?",new Date(now).toISOString().slice(0,7));
    const held = this.queue.heldJobs().map(({id,kind,targetUrl}) => ({id,kind,targetUrl}));
    const lastProblem = this.db.prepare("SELECT problem FROM office_reviews WHERE problem IS NOT NULL LIMIT 1").get();
    const attempts = this.discovery.count();
    const recent = this.db.prepare("SELECT result FROM office_attempts WHERE finished IS NOT NULL ORDER BY started DESC LIMIT 1").get();
    const issue = this.mode === "live" && !this.telegram ? "Waiting for Telegram. Work is paused until queued commands are checked."
      : recent && recent.result !== "ok" ? "Search interrupted. Coverage has not advanced."
      : spent >= paceAllowanceUsd(this.cap,new Date(now)) ? "AI reviews waiting for budget"
      : String(lastProblem?.problem ?? "");
    return {
      mode:this.mode, running:this.state.get("office.mode")==="running" && !this.queue.isPaused(),
      hold:this.state.get("office.hold") || "", browser:now-this.browserAt<95_000, sender:now-this.senderAt<150_000,
      telegram:this.telegram, ...attempts, target:TARGET, spent, cap:this.cap, issue, backup:this.backup, held,
      unique:n("SELECT count(*) n FROM office_reviews WHERE received>=?", day),
      leads:n("SELECT count(*) n FROM leads WHERE created_at>=?",since),
      prospects:n(`SELECT count(*) n FROM office_reviews r LEFT JOIN opportunities o ON o.post_id=r.post_id
        WHERE r.stage='opportunity' AND r.received>=? AND coalesce(o.dismissed,0)=0
        AND NOT EXISTS (SELECT 1 FROM leads l WHERE l.post_id=r.post_id)`,day),
      pending:n("SELECT count(*) n FROM leads WHERE status IN ('pending','editing')"),
      queued:n("SELECT count(*) n FROM send_jobs WHERE status IN ('queued','claimed')"),
      backlog:n("SELECT count(*) n FROM office_reviews WHERE stage IN ('filter','gate','score','draft','notify')"),
      weeklySpend:n(`SELECT coalesce(sum(c.cost_usd),0) n FROM claude_calls c
        JOIN office_reviews r ON c.subject_id=r.post_id WHERE r.received>=?`,now-7*86_400_000),
      stats:this.discovery.stats(),
      samples:this.mode === "pilot" ? this.db.prepare(
        "SELECT author_name author,url,substr(text,1,240) excerpt FROM posts ORDER BY rowid DESC LIMIT 5"
      ).all() : [],
    };
  }
  report() {
    const s = this.status();
    return [s.hold || (s.running ? "Running" : "Stopped"),
      `Last 30 minutes · ${s.completed}/${s.target} distinct searches completed, ${s.attempts} attempts`,
      `Last 24 hours · ${s.prospects} open prospects. ${s.backlog} pending reviews. ${s.held.length} sends to verify.`,
      s.issue].filter(Boolean).join("\n");
  }
}
