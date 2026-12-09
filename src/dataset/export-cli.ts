import { existsSync } from "node:fs";
import { loadConfig } from "../config.js";
import { openDb } from "../db.js";
import { exportDataset } from "./export.js";

if (existsSync(".env")) process.loadEnvFile(".env");
const cfg = loadConfig();
const dir = process.argv[2] ?? "data/dataset";
const counts = exportDataset(openDb(cfg.dbPath), dir);
console.log(`Exported to ${dir}:`, Object.keys(counts).length ? counts : "no calls recorded yet");
