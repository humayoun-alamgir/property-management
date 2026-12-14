# Property Management (web)

Property and rent management for Inland Property Solutions. Built with **Next.js 16** (App Router, React Server Components, Server Actions) and **SQLite** (one file, via better-sqlite3).

## Run

```bash
npm install          # once (Node 20.9+)
npm run dev          # development, http://localhost:9003
npm run build        # production build
npm start            # production server, http://localhost:9003
```

On first start with an empty database, an `admin` user is created and its password is printed in the console.

Environment variables:

| Variable | Default | Purpose |
| --- | --- | --- |
| `PORT` / `HOST` | `9003` / `0.0.0.0` | Where `npm start` listens. Use `HOST=127.0.0.1` behind a reverse proxy (Caddy/Nginx). |
| `DATA_DIR` | `./data` | Database, session secret, backups |
| `DB_PATH` | `$DATA_DIR/property.db` | Database file |
| `ADMIN_PASSWORD` | random | Password for the first admin (empty database only) |
| `SESSION_SECRET` | `data/.secret` | Cookie signing secret (generated on first run) |
| `COOKIE_SECURE` | off | Set to `1` when served over HTTPS |

It needs a server with a real disk (VPS), not serverless hosting: the SQLite file must persist. Login throttling uses the client IP from `X-Forwarded-For`, so run it behind a reverse proxy that sets that header.

## How it works

| Area | Where |
| --- | --- |
| Pages (signed-in area, with top bar) | `src/app/(app)/…` — one folder per URL; `page.tsx` renders, `actions.ts` holds the Server Actions that save |
| Printable bill / money receipt | `src/app/(print)/…`, documents in `src/components/documents.tsx` |
| Sign-in, access checks | `src/app/login`, `src/server/auth.ts` (`requireUser` / `requirePerm` / `requireAdmin`), `src/server/session.ts` (signed cookie) |
| Security headers, per-request CSP nonce | `src/proxy.ts`, `next.config.ts` |
| Schema (all money stored as integer poisha) | `src/server/migrations/001_init.sql`. To change it, add `002_*.sql`; it applies automatically on start |
| Double-entry posting, balances | `src/server/services/ledger.ts` |
| Bill entry (rent, service, gas, metered water/electricity, extras, VAT, advance adjustment) | `src/server/services/billing.ts`, form parsing in `src/server/bills.ts` |
| Collections (oldest bill first, excess goes to advance, security deposit) | `src/server/services/collections.ts` |
| Profile screens (tenants, properties, owners, locations, accounts, gas rates, employees) | `src/server/masters.ts` — each screen is a field list; add a field there plus a column in a migration |
| Reports | `src/server/reports.ts` (one function per report), page `src/app/(app)/reports/[key]` |
| Backup download / restore | `src/app/settings/backup/route.ts`, `src/app/api/restore/route.ts`, `src/server/services/restore.ts` |
| Styles, icons | `src/app/globals.css`, `src/lib/icons.ts` + `src/components/ui.tsx` |

Every transaction is a **voucher** with balanced debit/credit **entries**. Key accounts: `AR` receivable, `ADVR`/`ADV` advance received/adjusted, `SECR` security deposit, `CAS` cash, `BAN` bank, and the `REN`, `SER`, `GAS`, `WAT`, `ELE` bill income accounts. Vouchers are never deleted; they are **voided** with a reason and drop out of every report.

## Backup

- **Export:** Setup → _Download backup_ gives a consistent `.db` copy of the database while the app runs.
- **Restore (admins):** Setup → _Restore backup_. Upload a `.db` backup; it is checked (SQLite header, integrity check, required tables, schema version, at least one active admin) and upgraded to the current schema on a staged copy, and a summary is shown. On confirmation the current data is saved to `data/backups/pre-restore-<time>.db`, the file is swapped in without a restart, and every user is signed out (user ids in the backup may belong to different people). Backups made by a newer app version are refused.
- **Manual restore (if the app won't start):** stop the app, replace `data/property.db` with the backup and delete any `property.db-wal` / `property.db-shm` next to it, then start the app.

## Migration from Access (one-time, retired)

The data was migrated once from the old Access app with `npm run import-accdb -- "file.accdb" [--replace]`. Access is no longer used; the script is kept only for reference.

## Checks

```bash
npm run typecheck    # route types + TypeScript
npm run build        # full production build
```
