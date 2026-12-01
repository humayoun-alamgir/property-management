import type { DB } from "../db.ts";
import { monthLabel } from "../lib/format.ts";
import { advanceBalance, LedgerError, postVoucher, receivableBalance, type LineInput } from "./ledger.ts";

export interface TenantRow {
  id: number;
  code: string;
  name: string;
  mobile: string;
  email: string;
  permanent_address: string;
  property_id: number | null;
  billing_type: string;
  agreement_date: string | null;
  effective_date: string | null;
  end_date: string | null;
  monthly_rent: number;
  service_charge: number;
  security_deposit: number;
  advance_received: number;
  adjust_advance: number;
  monthly_advance_adjust: number;
  gas_category_id: number | null;
  elec_meters: number;
  elec_rate: number;
  elec_rate_2: number;
  water_rate: number;
  sewerage_fixed: number;
  commission_based: number;
  active: number;
}

export interface TenantContext extends TenantRow {
  property_code: string | null;
  property_name: string | null;
  property_address: string | null;
  location_name: string | null;
  owner_name: string | null;
  owner_id: number | null;
  gas_rate: number | null;
  loc_elec_com: number | null;
  loc_elec_res: number | null;
  loc_water_com: number | null;
  loc_water_res: number | null;
  bill_header_name: string | null;
  bill_header_authorization: string | null;
}

export function getTenantContext(db: DB, tenantId: number): TenantContext | undefined {
  return db
    .prepare<[number], TenantContext>(
      `SELECT t.*, p.code AS property_code, p.name AS property_name,
              COALESCE(NULLIF(p.address, ''), p.sub_address) AS property_address,
              l.name AS location_name, COALESCE(o.name, lo.name) AS owner_name, COALESCE(p.owner_id, l.owner_id) AS owner_id,
              g.rate AS gas_rate,
              l.elec_rate_commercial AS loc_elec_com, l.elec_rate_residential AS loc_elec_res,
              l.water_rate_commercial AS loc_water_com, l.water_rate_residential AS loc_water_res,
              l.bill_header_name, l.bill_header_authorization
       FROM tenants t
       LEFT JOIN properties p ON p.id = t.property_id
       LEFT JOIN locations l ON l.id = p.location_id
       LEFT JOIN owners o ON o.id = p.owner_id
       LEFT JOIN owners lo ON lo.id = l.owner_id
       LEFT JOIN gas_categories g ON g.id = t.gas_category_id
       WHERE t.id = ?`,
    )
    .get(tenantId);
}

export interface Meter {
  meter: number;
  prev: number;
  curr: number;
  rate: number; // poisha per unit
}

export interface ExtraLine {
  account: string;
  amount: number;
  description: string;
}

export interface BillForm {
  tenantId: number;
  month: string;
  date: string;
  rent: number;
  service: number;
  gas: number;
  water: Meter & { sewerage: number };
  elec: Meter[];
  extras: ExtraLine[];
  vat: number;
  advAdjust: number;
  narration: string;
}

export interface BillDraft extends BillForm {
  tenant: TenantContext;
  advBalance: number;
  previousDue: number;
  existingBillId: number | null;
}

function lastReading(db: DB, tenantId: number, account: string, meter: number): number {
  const row = db
    .prepare<[number, string, number], { r: number }>(
      `SELECT reading_curr AS r FROM v_entries
       WHERE tenant_id = ? AND account_code = ? AND COALESCE(meter, 1) = ? AND reading_curr IS NOT NULL
       ORDER BY billing_month DESC, id DESC LIMIT 1`,
    )
    .get(tenantId, account, meter);
  return row?.r ?? 0;
}

export function existingBill(db: DB, tenantId: number, month: string): number | null {
  const row = db
    .prepare<[number, string], { id: number }>(
      "SELECT id FROM vouchers WHERE type = 'BILL' AND void = 0 AND tenant_id = ? AND billing_month = ?",
    )
    .get(tenantId, month);
  return row?.id ?? null;
}

function vatRate(db: DB): number {
  const rows = db
    .prepare<[], { key: string; value: string }>("SELECT key, value FROM settings WHERE key IN ('vat_applicable', 'vat_on_rent')")
    .all();
  const map = new Map(rows.map((r) => [r.key, r.value]));
  if (map.get("vat_applicable") !== "Yes") return 0;
  const rate = Number(map.get("vat_on_rent") ?? 0);
  return Number.isFinite(rate) ? rate : 0;
}

/** Pre-fills a bill from the tenant profile, rates and last meter readings. */
export function buildBillDraft(db: DB, tenantId: number, month: string, date: string): BillDraft {
  const tenant = getTenantContext(db, tenantId);
  if (!tenant) throw new LedgerError("Tenant not found.");
  const commercial = tenant.billing_type === "Commercial";
  const elecRate = tenant.elec_rate || (commercial ? tenant.loc_elec_com : tenant.loc_elec_res) || 0;
  const waterRate = tenant.water_rate || (commercial ? tenant.loc_water_com : tenant.loc_water_res) || 0;
  const elec: Meter[] = [];
  const meters = Math.max(1, Math.min(2, tenant.elec_meters || 1));
  for (let m = 1; m <= meters; m++) {
    const prev = lastReading(db, tenantId, "ELE", m);
    elec.push({ meter: m, prev, curr: prev, rate: m === 2 ? tenant.elec_rate_2 || elecRate : elecRate });
  }
  const waterPrev = lastReading(db, tenantId, "WAT", 1);
  const advBalance = advanceBalance(db, tenantId);
  const advAdjust = tenant.adjust_advance ? Math.min(advBalance, tenant.monthly_advance_adjust) : 0;
  return {
    tenant,
    tenantId,
    month,
    date,
    rent: tenant.monthly_rent,
    service: tenant.service_charge,
    gas: tenant.gas_rate ?? 0,
    water: { meter: 1, prev: waterPrev, curr: waterPrev, rate: waterRate, sewerage: tenant.sewerage_fixed },
    elec,
    extras: [],
    vat: Math.round(tenant.monthly_rent * vatRate(db)),
    advAdjust: Math.max(0, advAdjust),
    narration: "",
    advBalance,
    previousDue: receivableBalance(db, tenantId),
    existingBillId: existingBill(db, tenantId, month),
  };
}

export function meterAmount(m: Meter): number {
  return Math.round((m.curr - m.prev) * m.rate);
}

export function saveBill(db: DB, form: BillForm, userId: number): { id: number; voucherNo: string } {
  const tenant = getTenantContext(db, form.tenantId);
  if (!tenant) throw new LedgerError("Tenant not found.");
  if (existingBill(db, form.tenantId, form.month)) {
    throw new LedgerError(`${tenant.name} is already billed for ${monthLabel(form.month)}. Void that bill first to re-enter it.`);
  }
  const meters = [form.water, ...form.elec];
  for (const m of meters) {
    if (m.curr < m.prev) throw new LedgerError("Current meter reading cannot be lower than the previous reading.");
  }

  const label = monthLabel(form.month);
  const invoiceNames = new Map(
    db
      .prepare<[], { code: string; invoice_name: string; name: string }>("SELECT code, invoice_name, name FROM accounts")
      .all()
      .map((a) => [a.code.toUpperCase(), a.invoice_name || a.name]),
  );
  const desc = (code: string) => `${invoiceNames.get(code) ?? code} for the month of ${label}`;

  const lines: LineInput[] = [];
  const credit = (account: string, amount: number, extra: Partial<LineInput> = {}) => {
    if (amount < 0) throw new LedgerError("Bill amounts cannot be negative.");
    if (amount > 0 || extra.readingCurr !== undefined) lines.push({ account, dr: 0, cr: amount, description: desc(account), ...extra });
  };

  credit("REN", form.rent);
  credit("SER", form.service);
  credit("GAS", form.gas);
  const waterUnits = form.water.curr - form.water.prev;
  const waterAmount = meterAmount(form.water) + form.water.sewerage;
  if (waterAmount > 0 || waterUnits > 0) {
    credit("WAT", waterAmount, {
      meter: 1,
      readingPrev: form.water.prev,
      readingCurr: form.water.curr,
      unitRate: form.water.rate,
    });
  }
  for (const m of form.elec) {
    const amount = meterAmount(m);
    if (amount > 0 || m.curr > m.prev) {
      credit("ELE", amount, { meter: m.meter, readingPrev: m.prev, readingCurr: m.curr, unitRate: m.rate });
    }
  }
  const billAccounts = new Set(
    db
      .prepare<[], { code: string }>("SELECT code FROM accounts WHERE category = 'BILL' AND active = 1")
      .all()
      .map((a) => a.code.toUpperCase()),
  );
  for (const x of form.extras) {
    if (x.amount <= 0) continue;
    const code = x.account.toUpperCase();
    if (!billAccounts.has(code) && code !== "ERFT") throw new LedgerError(`"${x.account}" is not a billable account.`);
    lines.push({ account: code, dr: 0, cr: x.amount, description: x.description || desc(code) });
  }
  credit("VAT", form.vat);

  const total = lines.reduce((s, l) => s + l.cr, 0);
  if (total <= 0) throw new LedgerError("The bill total must be greater than zero.");
  lines.push({ account: "AR", dr: total, cr: 0, description: `Rent and bills receivable for ${label} from ${tenant.name}` });

  if (form.advAdjust > 0) {
    const available = advanceBalance(db, form.tenantId);
    if (form.advAdjust > available) throw new LedgerError(`Advance adjustment exceeds the advance balance (${available / 100}).`);
    if (form.advAdjust > total) throw new LedgerError("Advance adjustment cannot exceed the bill total.");
    lines.push({ account: "ADV", dr: form.advAdjust, cr: 0, description: `Advance adjusted with bill of ${label}` });
    lines.push({ account: "AR", dr: 0, cr: form.advAdjust, description: `Advance adjusted with bill of ${label}` });
  }

  // Meter lines with zero amounts are kept for reading history; postVoucher drops zero lines,
  // so store readings on zero-amount lines by giving them a 0/0 line via a direct insert afterwards.
  const zeroReadingLines = lines.filter((l) => l.cr === 0 && l.dr === 0 && l.readingCurr !== undefined);
  const result = postVoucher(
    db,
    {
      type: "BILL",
      date: form.date,
      tenantId: form.tenantId,
      billingMonth: form.month,
      narration: form.narration || `Bill for ${label}`,
      createdBy: userId,
    },
    lines,
  );
  if (zeroReadingLines.length) {
    const insert = db.prepare(
      `INSERT INTO entries (voucher_id, line_no, account_code, tenant_id, billing_month, dr, cr, description, meter, reading_prev, reading_curr, unit_rate)
       VALUES (?, ?, ?, ?, ?, 0, 0, ?, ?, ?, ?, ?)`,
    );
    zeroReadingLines.forEach((l, i) =>
      insert.run(result.id, 100 + i, l.account, form.tenantId, form.month, l.description ?? "", l.meter ?? null, l.readingPrev ?? null, l.readingCurr ?? null, l.unitRate ?? null),
    );
  }
  return result;
}
