import { createCipheriv, createDecipheriv, createHash, randomBytes, randomUUID } from "node:crypto";
import { createReadStream } from "node:fs";
import { lstat, mkdir, open, readFile, readdir, realpath, rename, writeFile } from "node:fs/promises";
import { basename, dirname, isAbsolute, join, relative, resolve, sep } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { AppState } from "../db.js";

const magic = Buffer.from("ACCELDB1");
const DAY = 86_400_000;
const pending = new WeakMap<DatabaseSync, Promise<string>>();

function keyFor(env: NodeJS.ProcessEnv): Buffer {
  const value = env.OFFICE_BACKUP_KEY?.trim();
  if (!value || !/^[a-f0-9]{64}$/i.test(value)) throw new Error("OFFICE_BACKUP_KEY must be a 32-byte key in hex");
  return Buffer.from(value, "hex");
}

function within(root: string, file: string): boolean {
  const path = relative(root, file);
  return !isAbsolute(path) && path !== ".." && !path.startsWith(".." + sep);
}

/** Hash the actual encrypted file without making a second database-sized copy. */
async function checksum(path: string): Promise<string> {
  const hash = createHash("sha256");
  for await (const chunk of createReadStream(path)) hash.update(chunk);
  return hash.digest("hex");
}

async function writeSnapshot(db: DatabaseSync, path: string, key: Buffer): Promise<number> {
  if (typeof db.serialize !== "function") throw new Error("Upgrade Node to a build with SQLite serialize support");
  const bytes = db.serialize();
  const iv = randomBytes(12);
  const cipher = createCipheriv("aes-256-gcm", key, iv);
  cipher.setAAD(magic);
  const hash = createHash("sha256");
  const handle = await open(path, "wx", 0o600);
  async function append(block: Buffer) {
    hash.update(block);
    await handle.writeFile(block);
  }
  try {
    await append(Buffer.concat([magic, iv]));
    const step = 1024 * 1024;
    for (let pos = 0; pos < bytes.length; pos += step) {
      await append(cipher.update(bytes.subarray(pos, pos + step)));
    }
    await append(cipher.final());
    await append(cipher.getAuthTag());
    await handle.sync();
  } finally {
    bytes.fill(0);
    await handle.close();
  }
  if ((await checksum(path)) !== hash.digest("hex")) throw new Error("Encrypted backup verification failed");
  return bytes.length + magic.length + iv.length + 16;
}

/** Rotate only this database's snapshots. Preserve older files in a recoverable archive. */
async function archiveOlder(folder: string, id: string, cutoff: string): Promise<void> {
  const archive = join(folder, "Archive");
  for (const entry of await readdir(folder, { withFileTypes: true })) {
    const match = /^acceleret-(\d{4}-\d{2}-\d{2})-([a-f0-9-]{36})-[a-f0-9-]{36}\.enc$/.exec(entry.name);
    if (!entry.isFile() || !match || match[2] !== id || match[1]! >= cutoff) continue;
    await mkdir(archive, { recursive: true });
    if (!within(folder, await realpath(archive))) throw new Error("Backup archive must stay in the backup folder");
    const to = join(archive, entry.name);
    if (await exists(to)) throw new Error("Refusing to overwrite an archived backup");
    await rename(join(folder, entry.name), to);
  }
}

async function exists(path: string): Promise<boolean> {
  try {
    await lstat(path);
    return true;
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === "ENOENT") return false;
    throw error;
  }
}

async function runBackup(db: DatabaseSync, env: NodeJS.ProcessEnv, now: Date): Promise<string> {
  const dir = env.OFFICE_BACKUP_DIR?.trim();
  if (!dir && !env.OFFICE_BACKUP_KEY) return "Backup not configured";
  if (!dir || !isAbsolute(dir)) throw new Error("OFFICE_BACKUP_DIR must be an absolute Google Drive folder");
  const key = keyFor(env);
  const folder = await realpath(dir);
  const database = db.location();
  if (database && within(folder, await realpath(database))) throw new Error("Keep the working database outside the backup folder");

  // The latest 03:00 IST boundary, including catch-up when the PC was off.
  const period = now.getTime() + 150 * 60_000;
  const day = new Date(period).toISOString().slice(0, 10);
  const state = new AppState(db);
  const id = state.get("office.backupId") ?? randomUUID();
  if (!/^[a-f0-9-]{36}$/.test(id)) throw new Error("Invalid backup identity");
  const prefix = `acceleret-${day}-${id}-`;
  const file = state.get("office.backupFile");
  const status = `Verified in Drive folder · ${day} IST`;
  const keyId = createHash("sha256").update(key).digest("hex");
  if (file?.startsWith(prefix) && /^[a-f0-9-]{36}\.enc$/.test(file.slice(prefix.length)) &&
      state.get("office.backupKeyId") === keyId) {
    const path = join(folder, file);
    if (await exists(path)) {
      const info = await lstat(path);
      if (info.isFile() && info.size === Number(state.get("office.backupBytes"))) return status;
    }
  }

  await archiveOlder(folder, id, new Date(period - 13 * DAY).toISOString().slice(0, 10));
  if (db.isTransaction) throw new Error("Backup deferred until the database transaction finishes");
  state.set("office.backupId", id);
  const name = prefix + randomUUID() + ".enc";
  const path = join(folder, name);
  const size = await writeSnapshot(db, path + ".partial", key);
  await rename(path + ".partial", path);
  state.set("office.backupBytes", String(size));
  state.set("office.backupKeyId", keyId);
  state.set("office.backupFile", name);
  return status;
}

export function backupIfDue(db: DatabaseSync, env: NodeJS.ProcessEnv, now = new Date()): Promise<string> {
  const running = pending.get(db);
  if (running) return running;
  const task = runBackup(db, env, now).finally(() => pending.delete(db));
  pending.set(db, task);
  return task;
}

/** Authenticate and check the whole image before creating a new, stopped local copy. */
export async function restoreBackup(source: string, destination: string, env: NodeJS.ProcessEnv): Promise<void> {
  const key = keyFor(env);
  const input = await realpath(source);
  const target = join(await realpath(dirname(resolve(destination))), basename(destination));
  const dir = env.OFFICE_BACKUP_DIR?.trim();
  if (within(dirname(input), target) || (dir && within(await realpath(dir), target))) {
    throw new Error("Restore outside the backup folder");
  }
  for (const suffix of ["", "-wal", "-shm", "-journal"]) {
    if (await exists(target + suffix)) throw new Error("Restore requires an unused database path");
  }
  const payload = await readFile(input);
  if (payload.length <= 36 || !payload.subarray(0, 8).equals(magic)) throw new Error("Invalid backup format");
  const cipher = createDecipheriv("aes-256-gcm", key, payload.subarray(8, 20));
  cipher.setAAD(magic);
  cipher.setAuthTag(payload.subarray(-16));
  const image = cipher.update(payload.subarray(20, -16));
  cipher.final();
  // SQLite's memory databases cannot open a WAL. serialize() already included committed WAL pages.
  if (image[18] === 2 && image[19] === 2) image[18] = image[19] = 1;
  const restored = new DatabaseSync(":memory:");
  try {
    restored.deserialize(image);
    const checks = restored.prepare("PRAGMA integrity_check").all();
    if (checks.length !== 1 || checks[0]?.integrity_check !== "ok") throw new Error("SQLite integrity check failed");
    const state = new AppState(restored);
    state.set("office.mode", "stopped");
    state.set("office.hold", "Backup restored. Reconcile actions before resuming.");
    await writeFile(target, restored.serialize(), { flag: "wx", mode: 0o600, flush: true });
  } finally {
    restored.close();
    image.fill(0);
  }
}
