# Office PC controller

The Windows build runs a single loopback controller. The default pilot uses its own SQLite database and the discovery extension only. Live mode connects the transferred database, human review, messaging queue, Claude and backup task. The previous GCP runner remains a separate entry point. See the [operator guide](../docs/office-pc.md).

## Components and data flow

| Area | Contract |
| --- | --- |
| `src/office/run.ts` | `npm run office` uses `data/office-pilot.db` and requires no .env. `--live` requires an imported database at OFFICE_DB_PATH, sender token and model and Telegram credentials. Neither path needs Apify. |
| `controller.ts` | AppState keys `office.mode` and `office.hold` persist the operator's choice and pauses. Start and Stop use SQLite transactions with the sending queue. A disconnected Telegram poller blocks live work until updates drain. |
| `server.ts` and `dashboard.html` | Listen only on 127.0.0.1:47616. GET / sets an HttpOnly SameSite session cookie. GET /status and POST /start, /stop and /resolve require that cookie, the host check, local origin when present and X-Office-Control. A restart rotates the cookie. The UI can retry a read only. |
| `discovery-extension/` | Load separately from the sender. Pair with the random local key in `data/office-discovery.key`. The extension uses a bearer credential on GET /discovery/check, POST /discovery/next and POST /discovery/{claim ID}. The key cannot approve messages. Only trusted local users should have access to the PC. |
| `discovery.ts` | `office_queries` records last successful coverage and last wider search. `office_attempts` tracks claims and results. Only one attempt runs at a time. The rolling 500 allowance includes unsuccessful and manual attempts. Successful intake records matches, post IDs, optional imported activity aliases and pending reviews atomically. |
| `review.ts` | `office_reviews` records filter, gate, score, draft and notify progress. Reuse validated model outputs from `claude_calls` after interruption. Keep skipped, rejected and opportunity states separate. Preserve pending rows when pacing blocks the next call. |
| `import.ts` | Require a standalone snapshot and fresh output. Check integrity, foreign keys, claimed sends, checksum and row counts. The target is stopped and held. Compare its jobs and Telegram state with the server before use. |
| `deploy/office-autostart.ps1` | Optional per-user Windows sign-in task, with failure recovery. Preview with -WhatIf. The package requires Node 24.18 with SQLite serialization. Packaging uses the installed esbuild from the locked tsx dependency and Windows system tar. |

## Operational boundaries

- Display five latest unscored pilot samples and seven days of results by first matching category. Costs cover model calls on that cohort. One post can match many queries, but is credited once. The weekly count of approvals follows current lead status. Manual /search consumes a slot. No paid processing or outbound worker runs in pilot mode.
- The reader uses ordinary signed-in search and only the first rendered page. It does not guarantee complete retrieval or 500 successful searches in 30 minutes. It can miss partial content, posts older than the browser filter or results outside that page. A verified empty page is distinct from unreadable results. Three consecutive failed results hold the queue. Limits and verification stop immediately. No masking or bypass is included.
- Stop blocks new work. A submitted action cannot be recalled. A hold requires resolving the issue and pressing Start. Review unclear results manually before retrying. See [sender](chrome-sender.md). If Telegram accepted a card but lost the acknowledgement, two cards may appear for one lead. Approval and enqueue share a transaction. Stop preserves pending DMs and their wait.
- Reboot recovery requires Windows sign-in, Chrome running in the approved profile and both extensions ready. Keep one controller, one active Telegram poller and one sender. Pilot and live settings must stay separate. Never point the new runner at the laptop's historical app.db.
- The live app uses Google Drive for desktop. A locally verified snapshot is not proof of cloud sync. See [backup](office-backup.md). Prior snapshots in Archive still use quota.

## Verification

Run `npm test -- src/office src/extension/discovery.test.js`, then the full suite and typecheck. Use synthetic data for migration and recovery. Live DOM, headroom, search quality, Windows power recovery and Drive sync require an office PC trial. Compare qualified leads and approvals per 100 completed searches with actual Claude spend before changing the mix. Check the package contents for .env, databases, key files and sender configuration before sharing.

See [queries](office-queries.md), [Telegram](telegram.md), [deployment](deployment.md), [tests](testing.md) and [issues](known-issues.md).
