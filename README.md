# Property Management (web)

Web replacement for the MS Access "Property Management" app. It runs on Node.js, stores everything in one SQLite file, and uses server-rendered pages, so there is no build step.

## Run

```bash
npm install          # once (Node 20+)
npm start            # http://localhost:9003
```

On first start with an empty database, an `admin` user is created and its password is printed in the console.
Settings via env vars: `PORT` (9003), `HOST` (0.0.0.0, reachable from the office LAN), `DATA_DIR` (./data), `DB_PATH`, `ADMIN_PASSWORD`, `COOKIE_SECURE=1` when served over HTTPS.

## Import from Access

```bash
npm run import-accdb -- "Property Management_5.03_01 November 2026.accdb"           # into an empty DB
npm run import-accdb -- "file.accdb" --replace                                        # overwrite (backs up first)
```

The importer brings over business profile, chart of accounts, owners, locations and rates, properties, gas rates, tenants, employees, users (they keep their Access passwords, now hashed) and every journal row (`Detail_data`). Rows are grouped into balanced Bill, Money Receipt or Journal vouchers. Photos, NID images and attachments are **not** imported.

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

Setup → _Download backup_ gives a consistent copy of the database while the app runs. To restore, stop the app, replace `data/property.db`, and start it again.

## Checks

```bash
npm run typecheck
```
