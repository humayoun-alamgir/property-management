# Property Management (web)

Web replacement for the MS Access "Property Management" app. It runs on Node.js, stores everything in one SQLite file, and uses server-rendered pages, so there is no build step.

## Run

```bash
npm install          # once (Node 20+)
npm start            # http://localhost:9003
```

On first start with an empty database, an `admin` user is created and its password is printed in the console.
Settings via env vars: `PORT` (9003), `HOST` (0.0.0.0, reachable from the office LAN), `DATA_DIR` (./data), `DB_PATH`, `ADMIN_PASSWORD`, `COOKIE_SECURE=1` when served over HTTPS.

## Migration from Access (one-time, retired)

The data was migrated once from the old Access app with `npm run import-accdb -- "file.accdb" [--replace]`. Access is no longer used; the script is kept only for reference and is not part of normal operation.

## How it works

| Area                                                                                        | Where                                                                                                      |
| ------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------- |
| Schema (all money stored as integer poisha)                                                 | `src/db/001_init.sql`. To add changes, create `002_*.sql`; it auto-applies on start                        |
| Double-entry posting, balances                                                              | `src/services/ledger.ts`                                                                                   |
| Bill entry (rent, service, gas, metered water/electricity, extras, VAT, advance adjustment) | `src/services/billing.ts`                                                                                  |
| Collections (oldest bill first, excess goes to advance, security deposit)                   | `src/services/collections.ts`                                                                              |
| Master data screens (tenants, properties, owners, …)                                        | `src/routes/masters.ts`, where each screen is a field list; add a field there plus a column in a migration |
| Reports                                                                                     | `src/routes/reports.ts` (one function per report, rendered by `views/reports/report.ejs`)                  |
| Users and permissions                                                                       | `src/lib/auth.ts`, `/users`                                                                                |

Every transaction is a **voucher** with balanced debit/credit **entries**, matching the Access `Detail_data` journal.
Key accounts: `AR` receivable, `ADVR`/`ADV` advance received/adjusted, `SECR` security deposit, `CAS` cash, `BAN` bank, and the `REN`, `SER`, `GAS`, `WAT`, `ELE` bill income accounts. Vouchers are never deleted; they are **voided** with a reason and drop out of every report.

## Backup

- **Export:** Setup → _Download backup_ gives a consistent `.db` copy of the database while the app runs.
- **Restore (admins):** Setup → _Restore backup_. Upload a `.db` backup; it is checked (SQLite header, integrity check, required tables, schema version, at least one active admin) and upgraded to the current schema on a staged copy, and a summary is shown. On confirmation the current data is saved to `data/backups/pre-restore-<time>.db`, the file is swapped in without a restart, and every user is signed out (user ids in the backup may belong to different people). Backups made by a newer app version are refused.
- **Manual restore (if the app won't start):** stop the app, replace `data/property.db` with the backup and delete any `property.db-wal` / `property.db-shm` next to it, then start the app.

## Checks

```bash
npm run typecheck
```
