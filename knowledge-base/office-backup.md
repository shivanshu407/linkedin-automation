# Office PC database backups

The office controller calls `backupIfDue(db, env, now)` in `src/office/backup.ts`. This snapshots the whole SQLite database, including lead history, sender voice, drafts, approvals, queue status, model logs and costs. Credentials from `.env` and Chrome session files stay out of the snapshot. Treat the snapshot as confidential.

## Setup and schedule

Use the tested Node 24.18.0 runtime or another build with both SQLite `serialize` and `deserialize`. Provide two settings in the local environment.

| Setting | Value |
| --- | --- |
| `OFFICE_BACKUP_DIR` | An existing absolute folder dedicated to this bot inside Google Drive for desktop. Keep the working database and the project outside it. |
| `OFFICE_BACKUP_KEY` | A cryptographically random 32-byte key encoded as 64 hexadecimal characters. Keep a separate recovery copy in a password manager. Never put it in Drive with the snapshots. |

With neither setting the status is unconfigured. An invalid setting or failed write raises an error. The first check backs up the current state for the most recent 03:00 IST boundary. Subsequent checks reuse that day's snapshot. A missed run catches up once when the controller returns. The date in the name identifies the schedule period. Up to one day of changes can be missing, or longer after an outage.

The database tracks its own snapshot ID, completed file, size and recovery key fingerprint in `app_state`. A rotated key triggers a fresh snapshot. Keep older keys for earlier files. The active folder retains 14 daily periods. Older snapshots for this database move into its `Archive` subfolder. They remain recoverable and continue to consume Drive storage. Monitor quota.

## File integrity and recovery

The controller serializes committed state in memory and streams AES-256-GCM ciphertext to an exclusive `.partial` file. Each snapshot uses a fresh random nonce. It checks a SHA-256 digest after reading the file back and then publishes the `.enc` name. Only restore completed files. The local check cannot verify the cloud upload. Confirm the sync status in Drive and periodically test a copy downloaded from Drive. Budget memory for the whole database at backup and several copies at restore.

With production activity stopped, run this from the project root using the matching key. The target parent folder must exist and be private, outside Drive. Choose a fresh filename with no SQLite sidecars.

```powershell
node --import tsx src/office/backup-restore.ts "<absolute path to snapshot.enc>" "data/recovered.db"
```

`src/office/backup-restore.ts` reads environment settings and calls `restoreBackup`. Before creating the output, it authenticates the encrypted file and runs SQLite's integrity check in memory. The restored copy has `office.mode` set to `stopped` with a reconciliation hold. Opening that file for inspection does not launch Telegram or Chrome. Compare its job IDs, approvals, spend, drafts and delivery history with recent activity. Reconcile any sends since the snapshot before switching databases. Keep the prior database intact.

## Tests

`npm test -- src/office/backup.test.ts src/db.test.ts` covers the clock boundary, concurrent checks, key rotation, wrong keys, tampering, WAL recovery, hold state, target protection, archives and missing settings. Tests use synthetic local folders and databases. No Drive upload or live queue is involved.

Related reading includes [Deployment](deployment.md), [Dataset](dataset.md) and [Testing](testing.md).
