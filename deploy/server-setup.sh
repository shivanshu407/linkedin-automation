#!/usr/bin/env bash
# One-time setup of the GCP server (Debian 12). Run as root: sudo bash server-setup.sh <public-hostname>
# Installs Node 24 and Caddy, creates the unprivileged "bot" user and /opt/linkedin-bot, and installs the
# systemd service and the Caddy config. Safe to re-run.
set -euo pipefail
HOST="${1:?usage: server-setup.sh <public-hostname, e.g. 34-14-213-10.sslip.io>}"

apt-get update -y
apt-get install -y curl ca-certificates gnupg debian-keyring debian-archive-keyring apt-transport-https sqlite3

# Node 24 (NodeSource)
if ! node --version 2>/dev/null | grep -q '^v24'; then
  curl -fsSL https://deb.nodesource.com/setup_24.x | bash -
  apt-get install -y nodejs
fi

# Caddy (automatic HTTPS for the Chrome sender API)
if ! command -v caddy >/dev/null; then
  curl -1sLf 'https://dl.cloudsmith.io/public/caddy/stable/gpg.key' | gpg --dearmor -o /usr/share/keyrings/caddy-stable-archive-keyring.gpg
  curl -1sLf 'https://dl.cloudsmith.io/public/caddy/stable/debian.deb.txt' > /etc/apt/sources.list.d/caddy-stable.list
  apt-get update -y
  apt-get install -y caddy
fi

id bot >/dev/null 2>&1 || useradd --system --create-home --home-dir /opt/linkedin-bot --shell /usr/sbin/nologin bot
mkdir -p /opt/linkedin-bot/app /opt/linkedin-bot/data
chown -R bot:bot /opt/linkedin-bot
chmod 750 /opt/linkedin-bot

install -m 644 "$(dirname "$0")/linkedin-bot.service" /etc/systemd/system/linkedin-bot.service
sed "s/__HOST__/${HOST}/" "$(dirname "$0")/Caddyfile" > /etc/caddy/Caddyfile
systemctl daemon-reload
systemctl enable linkedin-bot
systemctl restart caddy
echo "Server ready. Next: deploy the app (deploy/deploy.ps1) and put .env in /opt/linkedin-bot/app/.env"
