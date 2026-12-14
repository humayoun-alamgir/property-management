import type { DB } from "@/server/db";
import { getDb } from "@/server/db";
import { isIsoDate, isMonth } from "@/lib/format";
import { all, FormError, intValue, moneyValue, str, toId } from "@/server/form";
import type { BillForm } from "@/server/services/billing";

export interface TenantOption {
  id: number;
  code: string;
  name: string;
  property: string | null;
}

export function tenantOptions(db: DB = getDb(), activeOnly = true): TenantOption[] {
  return db
    .prepare<[], TenantOption>(
      `SELECT t.id, t.code, t.name, p.code AS property
       FROM tenants t LEFT JOIN properties p ON p.id = t.property_id
       ${activeOnly ? "WHERE t.active = 1" : ""}
       ORDER BY t.name`,
    )
    .all();
}

/** Accounts offered as "other charges" on a bill. */
export function billAccounts(db: DB = getDb()): Array<{ code: string; name: string }> {
  return db
    .prepare<[], { code: string; name: string }>(
      `SELECT code, name FROM accounts
       WHERE active = 1 AND (category = 'BILL' OR code = 'ERFT') AND code NOT IN ('REN','SER','GAS','WAT','ELE','VAT')
       ORDER BY billing_serial, name`,
    )
    .all();
}

export interface BillListRow {
  id: number;
  voucher_no: string;
  date: string;
  billing_month: string;
  void: number;
  code: string;
  name: string;
  total: number | null;
  adjusted: number | null;
}

export function billsForMonth(month: string): BillListRow[] {
  return getDb()
    .prepare<[string], BillListRow>(
      `SELECT v.id, v.voucher_no, v.date, v.billing_month, v.void, t.code, t.name,
              (SELECT SUM(dr) FROM entries e WHERE e.voucher_id = v.id AND e.account_code = 'AR') AS total,
              (SELECT SUM(cr) FROM entries e WHERE e.voucher_id = v.id AND e.account_code = 'AR') AS adjusted
       FROM vouchers v JOIN tenants t ON t.id = v.tenant_id
       WHERE v.type = 'BILL' AND v.billing_month = ?
       ORDER BY v.void, t.name`,
    )
    .all(month);
}

export function billIdsForMonth(month: string): number[] {
  return getDb()
    .prepare<[string], { id: number }>(
      `SELECT v.id FROM vouchers v JOIN tenants t ON t.id = v.tenant_id
       WHERE v.type = 'BILL' AND v.void = 0 AND v.billing_month = ? ORDER BY t.name`,
    )
    .all(month)
    .map((r) => r.id);
}

export function parseBillForm(fd: FormData): BillForm {
  const tenantId = toId(str(fd, "tenant"));
  if (!tenantId) throw new FormError("Choose a tenant.");
  const month = str(fd, "month");
  if (!isMonth(month)) throw new FormError("Choose a billing month.");
  const date = str(fd, "date");
  if (!isIsoDate(date)) throw new FormError("Enter a valid bill date.");
  const elec = [1, 2]
    .filter((m) => str(fd, `elec_curr_${m}`) !== "" || str(fd, `elec_prev_${m}`) !== "")
    .map((m) => ({
      meter: m,
      prev: intValue(str(fd, `elec_prev_${m}`), `Meter ${m} previous reading`),
      curr: intValue(str(fd, `elec_curr_${m}`), `Meter ${m} current reading`),
      rate: moneyValue(str(fd, `elec_rate_${m}`), `Meter ${m} rate`),
    }));
  const accounts = all(fd, "extra_account");
  const amounts = all(fd, "extra_amount");
  const descs = all(fd, "extra_desc");
  const extras = accounts
    .map((account, i) => ({ account, amount: moneyValue(amounts[i], "Other charge"), description: descs[i] ?? "" }))
    .filter((x) => x.account !== "" && x.amount > 0);
  return {
    tenantId,
    month,
    date,
    rent: moneyValue(str(fd, "rent"), "Rent"),
    service: moneyValue(str(fd, "service"), "Service charge"),
    gas: moneyValue(str(fd, "gas"), "Gas bill"),
    water: {
      meter: 1,
      prev: intValue(str(fd, "water_prev"), "Water previous reading"),
      curr: intValue(str(fd, "water_curr"), "Water current reading"),
      rate: moneyValue(str(fd, "water_rate"), "Water rate"),
      sewerage: moneyValue(str(fd, "sewerage"), "Fixed water / sewerage"),
    },
    elec,
    extras,
    vat: moneyValue(str(fd, "vat"), "VAT"),
    advAdjust: moneyValue(str(fd, "adv_adjust"), "Advance adjustment"),
    narration: str(fd, "narration"),
  };
}
