# Deploys the current code to the GCP server and restarts the bot. Run from any folder:
#   powershell -File deploy\deploy.ps1
# Needs the gcloud CLI signed in with an account that has access to the project. The server keeps its own
# .env and database (/opt/linkedin-bot/data); this only replaces the code.
param(
  [string]$Project = "acceleret-linkedin-bot",
  [string]$Zone = "asia-south1-a",
  [string]$Vm = "linkedin-bot"
)
$ErrorActionPreference = "Stop"
$root = Split-Path -Parent $PSScriptRoot
$archive = Join-Path $env:TEMP "linkedin-bot-release.tgz"

Push-Location $root
try {
  tar -czf $archive --exclude=node_modules --exclude=data --exclude=.git --exclude=.env --exclude=extension/config.local.json --exclude=dist .
} finally {
  Pop-Location
}

# Each upload overwrites the same /tmp file; /tmp is cleared when the server reboots.
gcloud compute scp $archive "${Vm}:/tmp/release.tgz" --project $Project --zone $Zone --quiet
gcloud compute ssh $Vm --project $Project --zone $Zone --quiet --strict-host-key-checking=no --command (
  "sudo -u bot tar -xzf /tmp/release.tgz -C /opt/linkedin-bot/app && " +
  "sudo -u bot bash -c 'cd /opt/linkedin-bot/app && npm ci --no-audit --no-fund --loglevel=error' && " +
  "sudo systemctl restart linkedin-bot && sleep 5 && systemctl is-active linkedin-bot"
)
