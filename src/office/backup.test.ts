import { existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { afterEach, describe, expect, it } from "vitest";
import { AppState, openDb } from "../db.js";
import { backupIfDue, restoreBackup } from "./backup.js";

const at = new Date("2026-12-13T21:30:00Z");
const open: DatabaseSync[] = [];
afterEach(() => {
  for (const db of open.splice(0)) db.close();
});

function setup() {
  const root = mkdtempSync(join(tmpdir(), "office-backup-"));
  const folder = join(root, "Drive");
  mkdirSync(folder);
  const env = { OFFICE_BACKUP_DIR: folder, OFFICE_BACKUP_KEY: "ab".repeat(32) };
  const db = openDb(join(root, "live.db"));
  open.push(db);
  const snapshot = () => join(folder, new AppState(db).get("office.backupFile")!);
  return { db, folder, env, snapshot, target: join(root, "restored.db") };
}

describe("office snapshots", () => {
  it("catches up once, switches days at 03:00 IST and coalesces concurrent ticks", async () => {
    const { db, folder, env } = setup();
    expect(await backupIfDue(db, env, new Date(+at - 1))).toContain("2026-12-13");
    const first = backupIfDue(db, env, at);
    expect(backupIfDue(db, env, at)).toBe(first);
    expect(await first).toContain("2026-12-14");
    await backupIfDue(db, env, new Date(+at + 60_000));
    expect(readdirSync(folder)).toHaveLength(2);
  });

  it("restores committed WAL data, pending work and spend into a stopped database", async () => {
    const { db, folder, env, snapshot, target } = setup();
    db.exec("PRAGMA journal_mode=WAL");
    const state = new AppState(db);
    state.set("office.mode", "running");
    state.set("progress", "38");
    db.exec(`
      INSERT INTO posts (id,url,text,author_name,first_seen) VALUES ('x','url','private-text','name','now');
      INSERT INTO leads (post_id,score_json,status,created_at) VALUES ('x','{}','approved','now');
      INSERT INTO drafts (lead_id,version,comment,dm,created_at) VALUES (1,1,'private-comment','private-dm','now');
      INSERT INTO send_jobs (lead_id,kind,target_url,text,status,not_before,created_at)
        VALUES (1,'comment','url','private-comment','queued','now','now');
      INSERT INTO claude_spend (month,at,model,purpose,cost_usd) VALUES ('2026-12','now','x','gate',0.005);
    `);
    await backupIfDue(db, env, at);
    expect(readdirSync(folder)).toHaveLength(1);
    const bytes = readFileSync(snapshot());
    expect(bytes.includes("private-comment")).toBe(false);
    expect(bytes.includes("SQLite format")).toBe(false);
    state.set("progress", "39");
    await restoreBackup(snapshot(), target, env);
    const restored = new DatabaseSync(target, { readOnly: true });
    open.push(restored);
    const recovered = new AppState(restored);
    expect(recovered.get("progress")).toBe("38");
    expect(recovered.get("office.mode")).toBe("stopped");
    expect(recovered.get("office.hold")).toContain("Reconcile");
    expect(restored.prepare("SELECT status FROM send_jobs").get()?.status).toBe("queued");
    expect(restored.prepare("SELECT dm FROM drafts").get()?.dm).toBe("private-dm");
    expect(restored.prepare("SELECT cost_usd FROM claude_spend").get()?.cost_usd).toBe(0.005);
    expect(state.get("office.mode")).toBe("running");
  });

  it("rejects an incorrect key or modified ciphertext before writing any plaintext", async () => {
    const { db, folder, env, snapshot, target } = setup();
    await backupIfDue(db, env, at);
    await expect(restoreBackup(snapshot(), target, { ...env, OFFICE_BACKUP_KEY: "cd".repeat(32) })).rejects.toThrow();
    const bad = readFileSync(snapshot());
    bad[100] = bad[100]! ^ 1;
    const corrupt = join(folder, "corrupt.enc");
    writeFileSync(corrupt, bad, { flag: "wx" });
    await expect(restoreBackup(corrupt, target, env)).rejects.toThrow();
    expect(existsSync(target)).toBe(false);
  });

  it("creates a fresh snapshot after key rotation without replacing the old one", async () => {
    const { db, env, snapshot, target } = setup();
    await backupIfDue(db, env, at);
    const old = snapshot();
    const next = { ...env, OFFICE_BACKUP_KEY: "cd".repeat(32) };
    await backupIfDue(db, next, at);
    expect(snapshot()).not.toBe(old);
    expect(existsSync(old)).toBe(true);
    await restoreBackup(snapshot(), target, next);
    expect(existsSync(target)).toBe(true);
  });

  it("protects existing files, sidecars and the Drive folder from a restore", async () => {
    const { db, folder, env, snapshot, target } = setup();
    await backupIfDue(db, env, at);
    await expect(restoreBackup(snapshot(), join(folder, "oops.db"), env)).rejects.toThrow(/outside/);
    writeFileSync(target + "-wal", "existing", { flag: "wx" });
    await expect(restoreBackup(snapshot(), target, env)).rejects.toThrow(/unused/);
    writeFileSync(target, "original", { flag: "wx" });
    await expect(restoreBackup(snapshot(), target, env)).rejects.toThrow(/unused/);
    expect(readFileSync(target, "utf8")).toBe("original");
  });

  it("archives snapshots beyond 14 days and keeps unrelated files untouched", async () => {
    const { db, folder, env, snapshot } = setup();
    await backupIfDue(db, env, at);
    const old = snapshot();
    writeFileSync(join(folder, "other.enc"), "other", { flag: "wx" });
    await backupIfDue(db, env, new Date(+at + 13 * 86_400_000));
    expect(existsSync(old)).toBe(true);
    await backupIfDue(db, env, new Date(+at + 14 * 86_400_000));
    expect(existsSync(old)).toBe(false);
    expect(readdirSync(join(folder, "Archive"))).toHaveLength(1);
    expect(readFileSync(join(folder, "other.enc"), "utf8")).toBe("other");
  });

  it("waits for configuration and never writes an unencrypted fallback", async () => {
    const { db, folder, env } = setup();
    expect(await backupIfDue(db, {}, at)).toContain("not configured");
    await expect(backupIfDue(db, { ...env, OFFICE_BACKUP_KEY: "short" }, at)).rejects.toThrow(/KEY/);
    await expect(backupIfDue(db, { ...env, OFFICE_BACKUP_DIR: "relative" }, at)).rejects.toThrow(/absolute/);
    db.exec("BEGIN");
    await expect(backupIfDue(db, env, at)).rejects.toThrow(/transaction/);
    db.exec("ROLLBACK");
    expect(readdirSync(folder)).toHaveLength(0);
  });
});
