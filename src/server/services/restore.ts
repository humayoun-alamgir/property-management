import Database from "better-sqlite3";
import { randomBytes } from "node:crypto";
import { closeSync, existsSync, mkdirSync, openSync, readdirSync, readFileSync, readSync, renameSync, rmSync, statSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { DATA_DIR, latestSchemaVersion, openDb, replaceDatabase } from "@/server/db";

/** Uploads and staged (validated, not yet applied) restores live here, on the same disk as the database. */
export const RESTORE_DIR = join(DATA_DIR, "restore");
const BACKUP_DIR = join(DATA_DIR, "backups");
const STAGE_TTL_MS = 60 * 60 * 1000;
const SQLITE_MAGIC = Buffer.from("SQLite format 3\0", "latin1");
const REQUIRED_TABLES = ["settings", "users", "owners", "locations", "properties", "gas_categories", "tenants", "accounts", "employees", "vouchers", "entries"];
const TOKEN_RE = /^[a-f0-9]{32}$/;

export class RestoreError extends Error {}

export interface BackupSummary {
  token: string;
  originalName: string;
  sizeBytes: number;
  uploadedAt: string;
  schemaVersion: number;
  upgraded: boolean;
  business: string;
  tenants: number;
  activeTenants: number;
  properties: number;
  vouchers: number;
  voidVouchers: number;
  firstVoucherDate: string | null;
  lastVoucherDate: string | null;
  receivable: number;
  admins: string[];
  users: number;
}

const stagedDb = (token: string) => join(RESTORE_DIR, `${token}.db`);
const stagedMeta = (token: string) => join(RESTORE_DIR, `${token}.json`);

/** Removes abandoned uploads and staged restores. */
export function cleanupRestoreDir(maxAgeMs = STAGE_TTL_MS): void {
  if (!existsSync(RESTORE_DIR)) return;
  const cutoff = Date.now() - maxAgeMs;
  for (const name of readdirSync(RESTORE_DIR)) {
    const file = join(RESTORE_DIR, name);
    try {
      if (statSync(file).mtimeMs < cutoff) rmSync(file, { force: true });
    } catch {
      // already gone
    }
  }
}

function hasSqliteHeader(file: string): boolean {
  const fd = openSync(file, "r");
  try {
    const buf = Buffer.alloc(SQLITE_MAGIC.length);
    return readSync(fd, buf, 0, buf.length, 0) === buf.length && buf.equals(SQLITE_MAGIC);
  } finally {
    closeSync(fd);
  }
}

/** Read-only structural checks before the file is ever opened for writing. Returns its schema version. */
function inspect(file: string): number {
  if (!hasSqliteHeader(file)) throw new RestoreError("This is not a database backup file. Choose a .db file made with “Download backup”.");
  let db: Database.Database;
  try {
    db = new Database(file, { readonly: true, fileMustExist: true });
  } catch {
    throw new RestoreError("The file could not be opened as a database. It may be damaged or incomplete.");
  }
  try {
    db.pragma("trusted_schema = OFF");
    const check = db.pragma("integrity_check", { simple: true });
    if (check !== "ok") {
      console.error("Restore rejected, integrity check failed:", check);
      throw new RestoreError("The backup is damaged and cannot be used. Try an older backup.");
    }
    const tables = new Set(db.prepare<[], { name: string }>("SELECT name FROM sqlite_master WHERE type = 'table'").all().map((r) => r.name));
    const missing = REQUIRED_TABLES.filter((t) => !tables.has(t));
    if (missing.length) throw new RestoreError(`This database is not from this app (missing: ${missing.join(", ")}).`);
    const version = db.pragma("user_version", { simple: true });
    if (typeof version !== "number" || version < 1) throw new RestoreError("This database is not from this app (no schema version).");
    if (version > latestSchemaVersion()) {
      throw new RestoreError("This backup was made by a newer version of the app. Update the app first, then restore it.");
    }
    return version;
  } catch (err) {
    if (err instanceof RestoreError) throw err;
    throw new RestoreError("The backup could not be read. It may be damaged.");
  } finally {
    db.close();
    // Opening a WAL-mode file creates empty side files next to it; the upload is a single file.
    for (const suffix of ["-wal", "-shm"]) rmSync(file + suffix, { force: true });
  }
}

/**
 * Validates an uploaded file and prepares it for restore: upgrades its schema on a private copy,
 * gathers a summary for the user to confirm, and stores it under a one-time token.
 * The uploaded file is always consumed (moved or deleted).
 */
export function stageBackup(uploadedPath: string, originalName: string): BackupSummary {
  mkdirSync(RESTORE_DIR, { recursive: true });
  const token = randomBytes(16).toString("hex");
  const target = stagedDb(token);
  try {
    const version = inspect(uploadedPath);
    renameSync(uploadedPath, target);

    const db = openDb(target); // applies any pending migrations to the staged copy
    try {
      const one = <T>(sql: string) => db.prepare<[], T>(sql).get();
      const admins = db
        .prepare<[], { username: string }>("SELECT username FROM users WHERE is_admin = 1 AND active = 1 ORDER BY username")
        .all()
        .map((r) => r.username);
      if (!admins.length) throw new RestoreError("The backup has no active administrator, so nobody could manage the app after restoring it.");
      const range = one<{ first: string | null; last: string | null }>("SELECT MIN(date) AS first, MAX(date) AS last FROM vouchers WHERE void = 0");
      const summary: BackupSummary = {
        token,
        originalName: originalName.slice(0, 200),
        sizeBytes: statSync(target).size,
        uploadedAt: new Date().toISOString(),
        schemaVersion: version,
        upgraded: version < latestSchemaVersion(),
        business: one<{ value: string }>("SELECT value FROM settings WHERE key = 'business_name'")?.value ?? "",
        tenants: one<{ n: number }>("SELECT COUNT(*) AS n FROM tenants")?.n ?? 0,
        activeTenants: one<{ n: number }>("SELECT COUNT(*) AS n FROM tenants WHERE active = 1")?.n ?? 0,
        properties: one<{ n: number }>("SELECT COUNT(*) AS n FROM properties")?.n ?? 0,
        vouchers: one<{ n: number }>("SELECT COUNT(*) AS n FROM vouchers WHERE void = 0")?.n ?? 0,
        voidVouchers: one<{ n: number }>("SELECT COUNT(*) AS n FROM vouchers WHERE void = 1")?.n ?? 0,
        firstVoucherDate: range?.first ?? null,
        lastVoucherDate: range?.last ?? null,
        receivable: one<{ b: number | null }>("SELECT SUM(dr - cr) AS b FROM v_entries WHERE account_code = 'AR'")?.b ?? 0,
        admins,
        users: one<{ n: number }>("SELECT COUNT(*) AS n FROM users WHERE active = 1")?.n ?? 0,
      };
      if (db.pragma("quick_check", { simple: true }) !== "ok") throw new RestoreError("The backup failed its check after upgrading. Try an older backup.");
      db.pragma("journal_mode = DELETE"); // fold everything into the single .db file
      writeFileSync(stagedMeta(token), JSON.stringify(summary));
      return summary;
    } finally {
      db.close();
    }
  } catch (err) {
    for (const f of [uploadedPath, `${uploadedPath}-wal`, `${uploadedPath}-shm`]) rmSync(f, { force: true });
    discardStaged(token);
    if (err instanceof RestoreError) throw err;
    console.error("Restore staging failed:", err);
    throw new RestoreError("The backup could not be prepared for restore. It may be damaged.");
  }
}

export function getStaged(token: string): BackupSummary | null {
  if (!TOKEN_RE.test(token) || !existsSync(stagedDb(token)) || !existsSync(stagedMeta(token))) return null;
  if (Date.now() - statSync(stagedMeta(token)).mtimeMs > STAGE_TTL_MS) {
    discardStaged(token);
    return null;
  }
  return JSON.parse(readFileSync(stagedMeta(token), "utf8")) as BackupSummary;
}

export function discardStaged(token: string): void {
  if (!TOKEN_RE.test(token)) return;
  for (const f of [stagedDb(token), stagedMeta(token), `${stagedDb(token)}-wal`, `${stagedDb(token)}-shm`]) rmSync(f, { force: true });
}

/** Swaps the staged backup in as the live database. Returns the file name of the safety copy of the old data. */
let restoreInProgress = false;

export async function applyStaged(token: string): Promise<string> {
  if (restoreInProgress) throw new RestoreError("Another restore is already running. Wait a moment and check again.");
  if (!getStaged(token)) throw new RestoreError("This restore has expired or was already used. Upload the backup again.");
  restoreInProgress = true;
  try {
    const stamp = new Date().toISOString().replace(/[:.]/g, "-");
    const safetyName = `pre-restore-${stamp}.db`;
    await replaceDatabase(stagedDb(token), join(BACKUP_DIR, safetyName));
    discardStaged(token);
    return safetyName;
  } finally {
    restoreInProgress = false;
  }
}
