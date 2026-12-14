# Acceleret LinkedIn discovery on Windows

Use the dedicated office PC, Chrome signed into the authorized account and Node.js 24.18.0 (tested). The controller needs no public address. All commands below run in PowerShell inside the extracted Windows package. Keep it on a local disk outside synced folders.

## First run

1. Extract the entire archive to a new folder. Double-click “Start Pilot.cmd”. The dashboard opens at http://127.0.0.1:47616/ . Keep the controller window open. Start with the pilot stopped. No Apify token or other credentials are needed.
2. In Chrome, open chrome://extensions, enable Developer mode and use Load unpacked to select the discovery-extension folder. The separate extension folder is for approved outreach after migration. Leave it alone during the pilot.
3. Open data\office-discovery.key on this PC. Paste its contents into Acceleret Discovery and click Connect. Keep the key private. It only connects discovery to localhost. Connection status can take 30 seconds to update.
4. Before pressing Start, make sure another search process is not running for the same account. Press Start on the dashboard. Watch the separate results tab. Use Latest posts to compare five unscored samples with the signed-in browser. Press Stop to hold the queue. A pilot runs no paid scoring, Telegram polling, backups or outreach. It never sends a LinkedIn message.
5. Close the controller with Ctrl+C after Stop. Reopen to check it stays stopped. Rehearse recovery after interruption. For optional automatic pilot startup run .\office-autostart.ps1 after consulting the startup notes below.

## What to check

The last 30 minutes show completed distinct searches and attempts. The 500 target includes manual attempts and retries. It is not a measured throughput guarantee. One search reads the first rendered page only. The pilot keeps links and post text in data\office-pilot.db. It does not paginate through LinkedIn. Zero results need an explicit empty result page. An unfamiliar layout, page failure or login prompt does not count as a successful search. First use and periodic wider searches can overlap. The controller uses activity IDs to avoid repeat processing.

If verification or a limit appears, resolve it in the normal browser. Check any unresolved sends against LinkedIn before confirming an outcome. Retry only if the original was definitely never submitted. Press Start once the problem is resolved. Stop cannot retract actions already submitted.

## Live handoff for the operator

Keep production running on its current host until a successful pilot, a test restoration and an agreed cutover. Never run two Telegram pollers. Never transfer a browser session, package the .env file or use the old laptop database as the source.

1. Pause production work, reconcile in-flight results and stop the server service with automatic restart disabled. Export a consistent standalone SQLite snapshot using the SQLite backup command from the live database. Transfer it to the dedicated PC securely. Preserve the original. Keep live database files outside Google Drive.
2. With the pilot closed, run the command below with the real snapshot path. It requires an unused output file, checks the data and sets a hold. Compare the printed counts, approvals, sender voice, queue dependencies and last send results with the source.

    node import.mjs "C:\path\to\offline-snapshot.db" "data\office.db"

3. Copy .env.example to .env only if no .env exists. Configure OFFICE_DB_PATH=data/office.db, ANTHROPIC_API_KEY, TELEGRAM_BOT_TOKEN, TELEGRAM_CHAT_ID and SENDER_API_TOKEN securely. Retain the Claude monthly cap. No APIFY_TOKEN is needed. Set OFFICE_BACKUP_DIR to an existing, dedicated absolute Google Drive for desktop folder and OFFICE_BACKUP_KEY to 32 random bytes as 64 hex characters. Keep the key in a password manager separately. Do not share either key in chat.
4. Load the updated extension folder in the authorized Chrome profile. Use the sender popup to explicitly save http://127.0.0.1:47615 and the matching sender token, with dry run on. Existing stored settings override file defaults. Ensure old sender installations cannot consume jobs. Use the same discovery-extension as the pilot.
5. With the server offline and both extensions checked, start the controller in live mode.

    node office.mjs --live --open

6. Inspect the stopped dashboard, Telegram /status and /queue. Confirm Drive has synchronized the backup. Test a restore to a new local file with the same key.

    node restore.mjs "G:\path\to\snapshot.enc" "data\restore-check.db"

7. After reconciliation, Start enables discovery, paid processing and review. Verify the first approved action in sender dry run. The controller pauses after a successful dry run. Enable actual sending only after checking it. Reopen the dashboard and press Start. Only the authorized operator should approve an action. Once approved, an eligible comment, connection and DM after acceptance can proceed.
8. Use /prospects for quiet opportunities. Promote prepares a draft for review. Edit, approve or skip. /pause and /resume share the desktop controls. /profile reads the saved voice. Changing it through Apify is disabled. Silence after an empty search is intentional.

## Startup, recovery and rollback

Use .\office-autostart.ps1 -Live on the office PC for sign-in startup and failure recovery. Preview with -WhatIf. It refuses to overwrite an existing task. Choose pilot or live for the task. If changing modes, inspect the existing Acceleret Office Controller task and change its action arguments in Windows Task Scheduler. The controller must run in the package folder. Chrome must also open in the same signed-in Windows session. Enable Chrome startup through normal Windows sign-in settings on the dedicated PC. The controller restores the saved state after sign-in. It cannot work while the computer is off, asleep or waiting for a user session. A verification hold remains in force.

Backups run in live mode at 03:00 IST with catch-up. Check the Google Drive sync indicator. Older snapshots move to Archive after 14 daily periods and continue consuming quota. A recovered snapshot can be missing later activity. Verify each affected send before resuming. If moving back to GCP, stop the office process first and carry over the latest database including statuses. Reconcile held and interrupted work before using any older application version. Keep one sender and one poller active. Review retained cloud resources and billing separately.

## Running from the repository

Use npm run office for pilot, npm run office:import -- <source> <destination> for migration, npm run office -- --live for live and npm run office:restore -- <snapshot> <destination> for restore. The startup script is under deploy. The original npm run bot still runs the older GCP workflow.
