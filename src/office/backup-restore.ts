import { existsSync } from "node:fs";
import { restoreBackup } from "./backup.js";

const [source, target] = process.argv.slice(2);
if (!source || !target || process.argv.length !== 4) {
  console.error("Usage: node --import tsx src/office/backup-restore.ts <snapshot.enc> <new-local-file.db>");
  process.exitCode = 1;
} else {
  try {
    if (existsSync(".env")) process.loadEnvFile(".env");
    await restoreBackup(source, target, process.env);
    console.log("Restored and stopped. Reconcile all sends since the snapshot before starting.");
  } catch (error) {
    console.error("Restore failed:", error instanceof Error ? error.message : "unknown error");
    process.exitCode = 1;
  }
}
