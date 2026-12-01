import type { DB } from "../db.ts";
import { amountInWords } from "../lib/format.ts";
import { getTenantContext, type TenantContext } from "./billing.ts";
import { advanceBalance, getVoucher, receivableBalance, securityBalance, type EntryRow, type VoucherRow } from "./ledger.ts";

export const SETTING_KEYS = {
  business_name: "Business name",
  business_address: "Address",
  business_mobile: "Phone / hotline",
  business_email: "Email",
  business_note: "Tagline (shown under the name)",
  bill_header_name: "Default bill header (collector name)",
  bill_header_authorization: "Default bill header (authorization line)",
  receipt_description: "Money receipt description",
  bill_footer: "Bill footer note",
  vat_applicable: "VAT applicable (Yes / No)",
  vat_on_rent: "VAT rate on rent (fraction, e.g. 0.15)",
} as const;

export type SettingKey = keyof typeof SETTING_KEYS;
export type Settings = Record<SettingKey, string>;

export function getSettings(db: DB): Settings {
  const rows = db.prepare<[], { key: string; value: string }>("SELECT key, value FROM settings").all();
  const map = new Map(rows.map((r) => [r.key, r.value]));
  const out = {} as Settings;
  for (const k of Object.keys(SETTING_KEYS) as SettingKey[]) out[k] = map.get(k) ?? "";
  return out;
}

export interface InvoiceLine extends EntryRow {
  label: string;
  serial: number;
}

export interface Invoice {
  voucher: VoucherRow;
  tenant: TenantContext;
  settings: Settings;
  charges: InvoiceLine[];
  total: number;
  advanceAdjusted: number;
  netBill: number;
  previousDue: number;
  totalPayable: number;
  advanceBalance: number;
  securityBalance: number;
  words: string;
}

function accountLabels(db: DB) {
  return new Map(
    db
      .prepare<[], { code: string; name: string; invoice_name: string; billing_serial: number }>(
        "SELECT code, name, invoice_name, billing_serial FROM accounts",
      )
      .all()
      .map((a) => [a.code.toUpperCase(), { label: a.invoice_name || a.name, serial: a.billing_serial || 99 }]),
  );
}

export function buildInvoice(db: DB, voucherId: number): Invoice | null {
  const v = getVoucher(db, voucherId);
  if (!v || v.voucher.type !== "BILL" || !v.voucher.tenant_id) return null;
  const tenant = getTenantContext(db, v.voucher.tenant_id);
  if (!tenant) return null;
  const labels = accountLabels(db);
  const charges = v.entries
    .filter((e) => e.cr > 0 || (e.dr === 0 && e.cr === 0 && e.reading_curr !== null))
    .filter((e) => e.account_code.toUpperCase() !== "AR")
    .map((e) => {
      const l = labels.get(e.account_code.toUpperCase());
      return { ...e, label: (l?.label ?? e.account_code) + (e.meter === 2 ? " (Meter 2)" : ""), serial: l?.serial ?? 99 };
    })
    .sort((a, b) => a.serial - b.serial || a.line_no - b.line_no);
  const total = v.entries.filter((e) => e.account_code.toUpperCase() === "AR").reduce((s, e) => s + e.dr, 0);
  const advanceAdjusted = v.entries.filter((e) => e.account_code.toUpperCase() === "ADV").reduce((s, e) => s + e.dr, 0);
  const netBill = total - advanceAdjusted;
  const previousDue = v.voucher.void ? 0 : receivableBalance(db, tenant.id, voucherId);
  const totalPayable = previousDue + netBill;
  return {
    voucher: v.voucher,
    tenant,
    settings: getSettings(db),
    charges,
    total,
    advanceAdjusted,
    netBill,
    previousDue,
    totalPayable,
    advanceBalance: advanceBalance(db, tenant.id, voucherId + 1),
    securityBalance: securityBalance(db, tenant.id, voucherId + 1),
    words: amountInWords(totalPayable),
  };
}

export interface Receipt {
  voucher: VoucherRow;
  tenant: TenantContext;
  settings: Settings;
  lines: Array<EntryRow & { label: string }>;
  total: number;
  methodLabel: string;
  dueAfter: number;
  words: string;
}

export function buildReceipt(db: DB, voucherId: number): Receipt | null {
  const v = getVoucher(db, voucherId);
  if (!v || v.voucher.type !== "COLLECTION" || !v.voucher.tenant_id) return null;
  const tenant = getTenantContext(db, v.voucher.tenant_id);
  if (!tenant) return null;
  const lines = v.entries.filter((e) => e.cr > 0).map((e) => ({ ...e, label: e.description || e.account_code }));
  const total = lines.reduce((s, e) => s + e.cr, 0);
  return {
    voucher: v.voucher,
    tenant,
    settings: getSettings(db),
    lines,
    total,
    methodLabel: v.voucher.payment_method === "BAN" ? "Bank / Cheque" : "Cash",
    dueAfter: receivableBalance(db, tenant.id, voucherId + 1),
    words: amountInWords(total),
  };
}
