import Database from "better-sqlite3";
import { mkdirSync, readFileSync, readdirSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const here = dirname(fileURLToPath(import.meta.url));
export const ROOT = resolve(here, "..");
export const DATA_DIR = resolve(process.env.DATA_DIR ?? join(ROOT, "data"));
export const DB_PATH = resolve(process.env.DB_PATH ?? join(DATA_DIR, "property.db"));

export type DB = Database.Database;

/** Applies every src/db/NNN_*.sql file whose number is above PRAGMA user_version. */
function migrate(db: DB): void {
  const dir = join(here, "db");
  const files = readdirSync(dir)
    .filter((f) => /^\d{3}_.+\.sql$/.test(f))
    .sort();
  const current = db.pragma("user_version", { simple: true }) as number;
  for (const file of files) {
    const version = Number(file.slice(0, 3));
    if (version <= current) continue;
    const sql = readFileSync(join(dir, file), "utf8");
    db.transaction(() => {
      db.exec(sql);
      db.pragma(`user_version = ${version}`);
    })();
  }
}

/** Accounts the application logic relies on. Created if missing. */
export const SYSTEM_ACCOUNTS: ReadonlyArray<{
  code: string;
  name: string;
  category: "BILL" | "Others";
  statement: "Balance Sheet" | "Income Statement";
  type: "Asset" | "Liabilities" | "Equity" | "Income" | "Expenses";
  billing_serial: number;
  invoice_name: string;
}> = [
  { code: "CAS", name: "Cash in Hand", category: "Others", statement: "Balance Sheet", type: "Asset", billing_serial: 0, invoice_name: "" },
  { code: "BAN", name: "Cash At Bank", category: "Others", statement: "Balance Sheet", type: "Asset", billing_serial: 0, invoice_name: "" },
  { code: "AR", name: "Accounts Receivable", category: "Others", statement: "Balance Sheet", type: "Asset", billing_serial: 0, invoice_name: "" },
  { code: "ADV", name: "Advance Adjusted with Monthly Rent", category: "Others", statement: "Balance Sheet", type: "Asset", billing_serial: 0, invoice_name: "" },
  { code: "ADVR", name: "Advance Received from Tenant", category: "Others", statement: "Balance Sheet", type: "Liabilities", billing_serial: 0, invoice_name: "" },
  { code: "SECR", name: "Security Received from Tenant", category: "Others", statement: "Balance Sheet", type: "Liabilities", billing_serial: 0, invoice_name: "" },
  { code: "VAT", name: "VAT Payable to Government", category: "Others", statement: "Balance Sheet", type: "Liabilities", billing_serial: 0, invoice_name: "VAT on Rent" },
  { code: "OBE", name: "Opening Balance Equity", category: "Others", statement: "Balance Sheet", type: "Equity", billing_serial: 0, invoice_name: "" },
  { code: "REN", name: "Rent (from Tenant)", category: "BILL", statement: "Income Statement", type: "Income", billing_serial: 1, invoice_name: "Monthly Rent" },
  { code: "ELE", name: "Electricity Bill (from Tenant)", category: "BILL", statement: "Income Statement", type: "Income", billing_serial: 2, invoice_name: "Electricity Bill" },
  { code: "GAS", name: "Gas Bill (from Tenant)", category: "BILL", statement: "Income Statement", type: "Income", billing_serial: 3, invoice_name: "Gas Bill" },
  { code: "WAT", name: "Water & Sewerage Bill (from Tenant)", category: "BILL", statement: "Income Statement", type: "Income", billing_serial: 4, invoice_name: "Water & Sewerage Bill" },
  { code: "SER", name: "Service Charge (from Tenant)", category: "BILL", statement: "Income Statement", type: "Income", billing_serial: 7, invoice_name: "Service Charge" },
];

export function ensureSystemAccounts(db: DB): void {
  const insert = db.prepare(
    `INSERT OR IGNORE INTO accounts (code, name, category, statement, type, billing_serial, invoice_name)
     VALUES (@code, @name, @category, @statement, @type, @billing_serial, @invoice_name)`,
  );
  db.transaction(() => SYSTEM_ACCOUNTS.forEach((a) => insert.run(a)))();
}

export function openDb(path: string = DB_PATH): DB {
  mkdirSync(dirname(path), { recursive: true });
  const db = new Database(path);
  db.pragma("journal_mode = WAL");
  db.pragma("foreign_keys = ON");
  db.pragma("busy_timeout = 5000");
  migrate(db);
  ensureSystemAccounts(db);
  return db;
}

let instance: DB | undefined;
export function getDb(): DB {
  instance ??= openDb();
  return instance;
}
