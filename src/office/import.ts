import { DatabaseSync } from "node:sqlite";
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { createHash } from "node:crypto";
import { resolve } from "node:path";
import { pathToFileURL } from "node:url";
import { AppState } from "../db.js";

/** Import a consistent offline SQLite snapshot. Never operate on an active service's working file. */
export function importSnapshot(source: string, target: string) {
  for (const suffix of ["","-wal","-shm","-journal"]) {
    if (existsSync(target+suffix)) throw new Error("Choose an unused destination file");
    if (suffix && existsSync(source+suffix)) throw new Error("Use a standalone SQLite snapshot");
  }
  const input = new DatabaseSync(resolve(source),{readOnly:true});
  const tables = ["posts","leads","drafts","lead_events","send_jobs","sender_profiles","claude_spend","claude_calls","app_state"];
  try {
    if (input.prepare("PRAGMA integrity_check").get()?.integrity_check!=="ok" ||
        input.prepare("PRAGMA foreign_key_check").get()) throw new Error("Source integrity check failed");
    if (input.prepare("SELECT 1 FROM send_jobs WHERE status='claimed'").get()) {
      throw new Error("Resolve in-flight jobs on the source before migration");
    }
    const state = new AppState(input);
    if (state.get("office.pilot")==="1") throw new Error("A discovery pilot cannot be a production source");
    const counts = Object.fromEntries(tables.map(t => [t,input.prepare(`SELECT count(*) n FROM ${t}`).get()!.n]));
    const bytes = input.serialize();
    const hash = (value: Uint8Array) => createHash("sha256").update(value).digest("hex");
    writeFileSync(target,bytes,{flag:"wx",mode:0o600,flush:true});
    if (hash(bytes)!==hash(readFileSync(target))) throw new Error("Copied snapshot checksum mismatch");
    const output = new DatabaseSync(target);
    try {
      for (const t of tables) {
        if (output.prepare(`SELECT count(*) n FROM ${t}`).get()!.n!==counts[t]) throw new Error("Record count mismatch in "+t);
      }
      const migrated = new AppState(output);
      migrated.set("office.mode","stopped");
      migrated.set("office.hold","Imported snapshot. Verify jobs and Chrome dry run before Start.");
      migrated.set("sending_paused","1");
      migrated.set("office.imported","1");
      return counts;
    } finally { output.close(); }
  } finally { input.close(); }
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  const [, ,source,target] = process.argv;
  if (!source || !target) throw new Error("Provide the offline GCP snapshot and an unused destination file.");
  console.table(importSnapshot(source,target));
  console.log("Snapshot verified. The office controller will start stopped.");
}
