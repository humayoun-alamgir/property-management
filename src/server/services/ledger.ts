import type { DB } from "@/server/db";

export type VoucherType = "BILL" | "COLLECTION" | "JOURNAL" | "OPENING";

export const VOUCHER_PREFIX: Record<VoucherType, string> = {
  BILL: "BILL",
  COLLECTION: "MR",
  JOURNAL: "JV",
  OPENING: "OB",
};

export const VOUCHER_LABEL: Record<VoucherType, string> = {
  BILL: "Bill",
  COLLECTION: "Money Receipt",
  JOURNAL: "Journal Voucher",
  OPENING: "Opening Balance",
};

export interface LineInput {
  account: string;
  dr: number;
  cr: number;
  description?: string;
  tenantId?: number | null;
  billingMonth?: string | null;
  meter?: number | null;
  readingPrev?: number | null;
  readingCurr?: number | null;
  unitRate?: number | null;
}

export interface VoucherInput {
  type: VoucherType;
  date: string;
  tenantId?: number | null;
  billingMonth?: string | null;
  narration?: string;
  paymentMethod?: string | null;
  reference?: string;
  createdBy?: number | null;
  /** Only for the importer: keep a specific sequence number. */
  seq?: number;
}

export class LedgerError extends Error {}

export interface VoucherRow {
  id: number;
  type: VoucherType;
  seq: number;
  voucher_no: string;
  date: string;
  tenant_id: number | null;
  billing_month: string | null;
  narration: string;
  payment_method: string | null;
  reference: string;
  created_by: number | null;
  created_at: string;
  void: number;
  void_reason: string;
  voided_at: string | null;
}

export interface EntryRow {
  id: number;
  voucher_id: number;
  line_no: number;
  account_code: string;
  tenant_id: number | null;
  billing_month: string | null;
  dr: number;
  cr: number;
  description: string;
  meter: number | null;
  reading_prev: number | null;
  reading_curr: number | null;
  unit_rate: number | null;
}

/**
 * Validates and posts a balanced voucher in a single transaction.
 * Zero lines are dropped; the remaining lines must balance and be non-empty.
 */
export function postVoucher(db: DB, input: VoucherInput, lines: LineInput[]): { id: number; voucherNo: string } {
  const posted = lines.filter((l) => l.dr > 0 || l.cr > 0);
  if (posted.length < 2) throw new LedgerError("A voucher needs at least one debit and one credit line.");
  for (const l of posted) {
    if (!Number.isInteger(l.dr) || !Number.isInteger(l.cr) || l.dr < 0 || l.cr < 0) {
      throw new LedgerError("Amounts must be positive.");
    }
    if (l.dr > 0 && l.cr > 0) throw new LedgerError("A line cannot have both debit and credit.");
  }
  const dr = posted.reduce((s, l) => s + l.dr, 0);
  const cr = posted.reduce((s, l) => s + l.cr, 0);
  if (dr !== cr) throw new LedgerError(`Voucher is not balanced (debit ${dr / 100} ≠ credit ${cr / 100}).`);

  const accountExists = db.prepare<[string], { code: string }>("SELECT code FROM accounts WHERE code = ?");
  for (const l of posted) {
    if (!accountExists.get(l.account)) throw new LedgerError(`Unknown account code "${l.account}".`);
  }

  return db.transaction(() => {
    const seq =
      input.seq ??
      (db.prepare<[string], { s: number }>("SELECT COALESCE(MAX(seq), 0) + 1 AS s FROM vouchers WHERE type = ?").get(input.type)?.s ?? 1);
    const voucherNo = `${VOUCHER_PREFIX[input.type]}-${String(seq).padStart(5, "0")}`;
    const res = db
      .prepare(
        `INSERT INTO vouchers (type, seq, voucher_no, date, tenant_id, billing_month, narration, payment_method, reference, created_by)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      )
      .run(
        input.type,
        seq,
        voucherNo,
        input.date,
        input.tenantId ?? null,
        input.billingMonth ?? null,
        input.narration ?? "",
        input.paymentMethod ?? null,
        input.reference ?? "",
        input.createdBy ?? null,
      );
    const voucherId = Number(res.lastInsertRowid);
    const insertLine = db.prepare(
      `INSERT INTO entries (voucher_id, line_no, account_code, tenant_id, billing_month, dr, cr, description, meter, reading_prev, reading_curr, unit_rate)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    );
    posted.forEach((l, i) => {
      insertLine.run(
        voucherId,
        i + 1,
        l.account,
        l.tenantId === undefined ? (input.tenantId ?? null) : l.tenantId,
        l.billingMonth === undefined ? (input.billingMonth ?? null) : l.billingMonth,
        l.dr,
        l.cr,
        l.description ?? "",
        l.meter ?? null,
        l.readingPrev ?? null,
        l.readingCurr ?? null,
        l.unitRate ?? null,
      );
    });
    return { id: voucherId, voucherNo };
  })();
}

export function voidVoucher(db: DB, voucherId: number, userId: number, reason: string): void {
  const res = db
    .prepare("UPDATE vouchers SET void = 1, void_reason = ?, voided_by = ?, voided_at = datetime('now') WHERE id = ? AND void = 0")
    .run(reason, userId, voucherId);
  if (res.changes === 0) throw new LedgerError("Voucher not found or already void.");
}

export function getVoucher(db: DB, id: number): { voucher: VoucherRow; entries: EntryRow[] } | null {
  const voucher = db.prepare<[number], VoucherRow>("SELECT * FROM vouchers WHERE id = ?").get(id);
  if (!voucher) return null;
  const entries = db.prepare<[number], EntryRow>("SELECT * FROM entries WHERE voucher_id = ? ORDER BY line_no").all(id);
  return { voucher, entries };
}

// ---------------------------------------------------------------- balances

export interface MonthBalance {
  billing_month: string;
  balance: number;
}

/** Outstanding receivable per billing month (oldest first), excluding settled months. */
export function receivableByMonth(db: DB, tenantId: number, excludeVoucherId?: number): MonthBalance[] {
  return db
    .prepare<[number, number], MonthBalance>(
      `SELECT COALESCE(billing_month, '') AS billing_month, SUM(dr - cr) AS balance
       FROM v_entries
       WHERE account_code = 'AR' AND tenant_id = ? AND voucher_id <> ?
       GROUP BY COALESCE(billing_month, '')
       HAVING SUM(dr - cr) <> 0
       ORDER BY billing_month`,
    )
    .all(tenantId, excludeVoucherId ?? -1);
}

/** Sum of DR-CR (asset style) or CR-DR (liability style) for given accounts and tenant. */
function tenantBalance(db: DB, tenantId: number, accounts: string[], liability: boolean, beforeVoucherId?: number): number {
  const placeholders = accounts.map(() => "?").join(",");
  const expr = liability ? "cr - dr" : "dr - cr";
  const row = db
    .prepare<unknown[], { b: number | null }>(
      `SELECT SUM(${expr}) AS b FROM v_entries
       WHERE tenant_id = ? AND account_code IN (${placeholders}) AND voucher_id < ?`,
    )
    .get(tenantId, ...accounts, beforeVoucherId ?? Number.MAX_SAFE_INTEGER);
  return row?.b ?? 0;
}

export function receivableBalance(db: DB, tenantId: number, beforeVoucherId?: number): number {
  return tenantBalance(db, tenantId, ["AR"], false, beforeVoucherId);
}

/** Advance held for the tenant: ADVR received less ADV adjusted. */
export function advanceBalance(db: DB, tenantId: number, beforeVoucherId?: number): number {
  return tenantBalance(db, tenantId, ["ADVR", "ADV"], true, beforeVoucherId);
}

export function securityBalance(db: DB, tenantId: number, beforeVoucherId?: number): number {
  return tenantBalance(db, tenantId, ["SECR"], true, beforeVoucherId);
}
