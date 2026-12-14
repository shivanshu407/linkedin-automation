# Deployment: GCP server

The Windows package is a separate target. Follow the [operator guide](../docs/office-pc.md) and [controller](office-controller.md). Only one Telegram poller may run. For handoff, stop GCP with automatic restart disabled, reconcile outstanding sends, and take a consistent snapshot. Preserve the latest local database and send outcomes for rollback. See [Drive backups](office-backup.md).

## What it is
Since 2026-12-10 the bot runs on a Google Cloud VM, not on the user's laptop. The user asked that nothing depend on Claude or their PC, so an employee can take it over.
- **On the VM:** search, Claude calls, Telegram, the send queue, the database, and the Chrome sender API over HTTPS.
- **Not on the VM:** sending. That runs in the Chrome extension on the employee's PC, logged into the user's LinkedIn, because the user chose it over a server-side browser. See `decisions.md`.

## Where things are
| Item | Value |
|---|---|
| GCP account | acceleret.official@gmail.com |
| Project | `acceleret-linkedin-bot` (billing account `014503-774997-D3F8A3`, shared with Acceleret's other projects) |
| VM | `linkedin-bot`, zone `asia-south1-a` (Mumbai), e2-small, Debian 12, 20 GB pd-balanced |
| Static IP | `34.14.213.10` (`linkedin-bot-ip`) |
| HTTPS host | `https://34-14-213-10.sslip.io` (Caddy + Let's Encrypt; sslip.io maps the name to the IP, so no domain is needed) |
| Firewall | `allow-http-https` (tcp 80, 443) for tag `web`; SSH via the default rule |
| Service | systemd `linkedin-bot` (user `bot`), restarts always; Caddy as `caddy` |
| Code | `/opt/linkedin-bot/app` (replaced on each deploy) |
| Settings | `/opt/linkedin-bot/app/.env` (mode 600, owner bot). Same keys as local, except `DB_PATH=/opt/linkedin-bot/data/app.db` |
| Database | `/opt/linkedin-bot/data/app.db` (mode 600). Migrated from the laptop on 2026-12-10; the laptop's `data/app.db` is the pre-migration copy |
| Backups | Snapshot schedule `daily-backup` on the boot disk: daily at 21:30 UTC (03:00 IST), kept 14 days |

## Files (`deploy/`)
- `server-setup.sh <host>`: one-time, as root. Installs Node 24 (NodeSource), Caddy and sqlite3; creates user `bot` and `/opt/linkedin-bot/{app,data}`; installs the service and the Caddyfile. Safe to re-run.
- `linkedin-bot.service`: runs `node --no-warnings node_modules/tsx/dist/cli.mjs src/telegram/run.ts`, with hardening (ProtectSystem strict, writable only `/opt/linkedin-bot`).
- `Caddyfile`: `__HOST__ { reverse_proxy 127.0.0.1:47615 }`.
- `deploy.ps1`: packs the working tree (without node_modules, data, .git, .env, extension config, dist), copies it to `/tmp/release.tgz`, extracts it as `bot`, runs `npm ci` (dev dependencies included, because tsx runs the code), restarts, and prints `active`.
- `.gitattributes` keeps these files LF.

## Common commands (from a machine with gcloud signed in)
- **Deploy code:** `powershell -File deploy\deploy.ps1`
- **Logs:** `gcloud compute ssh linkedin-bot --project acceleret-linkedin-bot --zone asia-south1-a --command "sudo journalctl -u linkedin-bot -n 100 --no-pager"`
- **Restart:** the same, with `sudo systemctl restart linkedin-bot`
- **Health of the sender API:** `GET https://34-14-213-10.sslip.io/v1/health` with `Authorization: Bearer <SENDER_API_TOKEN>`. Expect 200 with the token, 401 without, 403 with a web `Origin`.
- **Extension package for a new PC:** run `npm run sender:setup -- --api-url https://34-14-213-10.sslip.io`, then zip `extension/` to `dist/Acceleret-LinkedIn-Sender.zip`. It contains the token: share it privately; `dist/` is gitignored.

## Conventions and gotchas
- **Only one bot may poll Telegram.** Never run `npm run bot` locally while the server runs: two pollers conflict, and two schedulers double-search.
- **Changing `.env` on the server:** edit `/opt/linkedin-bot/app/.env` as root, then restart. The token must match the extension's `config.local.json`.
- **Permanent-deletion rule:** the user's global rule blocks `rm`, `shred` and similar, even on this server (the SSH exception covers only the Pulse VPS). Deploys and setup overwrite and move files instead of deleting them.
- **The extension's `host_permissions`** include `https://34-14-213-10.sslip.io/*`. A new IP or host needs a manifest change and an extension reload.
- **Telegram groups:** commands arrive as `/cmd@Linkedinkabot`; the bot strips the suffix. To serve a group, set `TELEGRAM_CHAT_ID` to the group's (negative) id and restart.
- **Cost:** an e2-small in asia-south1 is roughly 15–20 USD a month, plus the IP and snapshots ⚠️ Needs verification against billing. It is paid from Acceleret's GCP credits while they last.

## How it is tested
Unit tests cover the code; the deployment itself was verified live on 2026-12-10:
- the service was `active` and logged "Lead bot running";
- HTTPS health returned 200/401/403;
- the deploy script ran end to end;
- the server ran the new code (grep).

There are no automated deployment tests.

Related: `chrome-sender.md`, `search-cycle.md`, `telegram.md`, `docs/operator-guide.md`.
