import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import type { DatabaseSync } from "node:sqlite";

/** One dataset example: exactly what the model saw and what it answered. */
export interface DatasetRow {
  id: number;
  at: string;
  purpose: string;
  subject_id: string | null;
  prompt_version: string;
  model: string;
  effort: string;
  system: string;
  input: string;
  output: unknown | null;
  stop_reason: string | null;
  cost_usd: number;
}

interface RawRow {
  id: number;
  at: string;
  purpose: string;
  subject_id: string | null;
  prompt_version: string;
  model_served: string;
  effort: string;
  system: string;
  user_input: string;
  output_json: string | null;
  stop_reason: string | null;
  cost_usd: number;
}

export function readDataset(db: DatabaseSync, purpose?: string): DatasetRow[] {
  const sql = `
    SELECT c.id, c.at, c.purpose, c.subject_id, c.prompt_version, c.model_served, c.effort,
           p.text AS system, c.user_input, c.output_json, c.stop_reason, c.cost_usd
    FROM claude_calls c JOIN prompts p ON p.version = c.prompt_version
    ${purpose ? "WHERE c.purpose = ?" : ""}
    ORDER BY c.id`;
  const stmt = db.prepare(sql);
  const rows = (purpose ? stmt.all(purpose) : stmt.all()) as unknown as RawRow[];
  return rows.map((r) => ({
    id: r.id,
    at: r.at,
    purpose: r.purpose,
    subject_id: r.subject_id,
    prompt_version: r.prompt_version,
    model: r.model_served,
    effort: r.effort,
    system: r.system,
    input: r.user_input,
    output: r.output_json == null ? null : JSON.parse(r.output_json),
    stop_reason: r.stop_reason,
    cost_usd: r.cost_usd,
  }));
}

/** Writes one JSONL file per purpose (score.jsonl, draft.jsonl, ...) into `dir`. Returns rows written per file. */
export function exportDataset(db: DatabaseSync, dir: string): Record<string, number> {
  mkdirSync(dir, { recursive: true });
  const byPurpose = new Map<string, DatasetRow[]>();
  for (const row of readDataset(db)) {
    const list = byPurpose.get(row.purpose) ?? [];
    list.push(row);
    byPurpose.set(row.purpose, list);
  }
  const counts: Record<string, number> = {};
  for (const [purpose, rows] of byPurpose) {
    writeFileSync(join(dir, `${purpose}.jsonl`), rows.map((r) => JSON.stringify(r)).join("\n") + "\n");
    counts[purpose] = rows.length;
  }
  return counts;
}
