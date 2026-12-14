// npm run sender:setup — creates the shared token the Chrome extension uses to reach the bot (once), adds it
// to .env, and writes extension/config.local.json so the extension needs no manual setup. Safe to re-run.
// For the GCP server: npm run sender:setup -- --api-url https://34-14-213-10.sslip.io
import { randomBytes } from "node:crypto";
import { existsSync, readFileSync, writeFileSync } from "node:fs";

export function ensureToken(envText: string, makeToken: () => string): { envText: string; token: string; created: boolean } {
  const m = /^SENDER_API_TOKEN=(.+)$/m.exec(envText);
  if (m?.[1]?.trim()) return { envText, token: m[1].trim(), created: false };
  const token = makeToken();
  const withoutEmpty = envText.replace(/^SENDER_API_TOKEN=\s*$/m, "").replace(/\n*$/, "\n");
  return { envText: `${withoutEmpty}SENDER_API_TOKEN=${token}\n`, token, created: true };
}

if (process.argv[1]?.replace(/\\/g, "/").endsWith("sending/setup-cli.ts")) {
  const envPath = ".env";
  const before = existsSync(envPath) ? readFileSync(envPath, "utf8") : "";
  const { envText, token, created } = ensureToken(before, () => randomBytes(24).toString("hex"));
  if (created) writeFileSync(envPath, envText);
  const port = Number(/^SENDER_API_PORT=(\d+)$/m.exec(envText)?.[1] ?? 47615);
  const flag = process.argv.indexOf("--api-url");
  const apiUrl = flag > 0 && process.argv[flag + 1] ? process.argv[flag + 1]!.replace(/\/+$/, "") : `http://127.0.0.1:${port}`;
  writeFileSync("extension/config.local.json", JSON.stringify({ apiUrl, token }, null, 2) + "\n");
  console.log(`Extension will talk to ${apiUrl}.`);
  console.log(`${created ? "Created" : "Kept"} SENDER_API_TOKEN in .env and wrote extension/config.local.json.`);
  console.log("Restart the bot so it starts the sender API, then load the extension folder in Chrome.");
}
