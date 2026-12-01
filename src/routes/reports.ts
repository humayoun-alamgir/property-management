import { Router, type Request } from "express";
import { getDb, type DB } from "../db.ts";
import { requirePerm } from "../lib/auth.ts";
import {
  addMonths, currentMonth, daysBetween, describeDays, isIsoDate, isMonth, monthDiff, monthLabel, dateLabel, todayIso,
} from "../lib/format.ts";
import { idParam, queryStr } from "../lib/http.ts";
import { tenantOptions } from "./bills.ts";

// ---------------------------------------------------------------- generic report model

type Kind = "text" | "money" | "num" | "date";
interface Col {
  label: string;
  kind?: Kind;
}
type Cell = string | number | null | { text: string | number; href: string; kind?: Kind };
interface Section {
  heading?: string;
  cols: Col[];
  rows: Cell[][];
  totals?: Cell[];
  empty?: string;
}
type FilterKind = "tenant" | "from" | "to" | "asof" | "month" | "account" | "select";
interface Filter {
  name: string;
  label: string;
  kind: FilterKind;
  options?: Array<{ value: string; label: string }>;
  allowAll?: boolean;
}
interface Report {
  title: string;
  subtitle?: string;
  filters: Filter[];
  values: Record<string, string>;
  sections: Section[];
  note?: string;
  ready?: boolean;
}

const link = (text: string | number, href: string, kind?: Kind): Cell => ({ text, href, kind });
const sum = (rows: Array<Record<string, unknown>>, key: string) => rows.reduce((s, r) => s + (Number(r[key]) || 0), 0);

function dateParam(req: Request, key: string, fallback: string): string {
  const v = queryStr(req, key);
  return isIsoDate(v) ? v : fallback;
}
function monthParam(req: Request, key = "month"): string {
  const v = queryStr(req, key);
  return isMonth(v) ? v : currentMonth();
}
const firstOfMonth = () => `${todayIso().slice(0, 8)}01`;

function tenantFilter(db: DB): Filter {
  return { name: "tenant", label: "Tenant", kind: "tenant", options: tenantOptions(db, false).map((t) => ({ value: String(t.id), label: `${t.name} (${t.code})` })) };
}

// ---------------------------------------------------------------- reports

type Builder = (req: Request, db: DB) => Report;

const LEDGER_ACCOUNTS: Record<string, { label: string; codes: string[]; liability: boolean }> = {
  AR: { label: "Receivable (bills & collections)", codes: ["AR"], liability: false },
  ADV: { label: "Advance (received & adjusted)", codes: ["ADVR", "ADV"], liability: true },
  SECR: { label: "Security deposit", codes: ["SECR"], liability: true },
};

const tenantLedger: Builder = (req, db) => {
  const tenantId = idParam(req.query["tenant"]);
  const from = dateParam(req, "from", "2000-01-01");
  const to = dateParam(req, "to", todayIso());
  const accountKey = Object.hasOwn(LEDGER_ACCOUNTS, queryStr(req, "account")) ? queryStr(req, "account") : "AR";
  const acc = LEDGER_ACCOUNTS[accountKey]!;
  const filters: Filter[] = [
    tenantFilter(db),
    { name: "account", label: "Ledger", kind: "select", options: Object.entries(LEDGER_ACCOUNTS).map(([value, a]) => ({ value, label: a.label })) },
    { name: "from", label: "From", kind: "from" },
    { name: "to", label: "To", kind: "to" },
  ];
  const values = { tenant: tenantId ? String(tenantId) : "", account: accountKey, from, to };
  if (!tenantId) return { title: "Tenant Ledger", filters, values, sections: [], ready: false };
  const tenant = db.prepare<[number], { name: string; code: string }>("SELECT name, code FROM tenants WHERE id = ?").get(tenantId);
  const expr = acc.liability ? "cr - dr" : "dr - cr";
  const ph = acc.codes.map(() => "?").join(",");
  const opening =
    db.prepare<unknown[], { b: number | null }>(`SELECT SUM(${expr}) AS b FROM v_entries WHERE tenant_id = ? AND account_code IN (${ph}) AND date < ?`).get(tenantId, ...acc.codes, from)?.b ?? 0;
  const rows = db
    .prepare<unknown[], { voucher_id: number; voucher_no: string; date: string; billing_month: string | null; description: string; dr: number; cr: number }>(
      `SELECT voucher_id, voucher_no, date, billing_month, description, dr, cr FROM v_entries
       WHERE tenant_id = ? AND account_code IN (${ph}) AND date BETWEEN ? AND ?
       ORDER BY date, voucher_id, line_no`,
    )
    .all(tenantId, ...acc.codes, from, to);
  let bal = opening;
  const out: Cell[][] = [[null, null, null, "Opening balance", null, null, opening]];
  for (const r of rows) {
    bal += acc.liability ? r.cr - r.dr : r.dr - r.cr;
    out.push([dateLabel(r.date), link(r.voucher_no, `/vouchers/${r.voucher_id}`), monthLabel(r.billing_month), r.description, r.dr || null, r.cr || null, bal]);
  }
  return {
    title: "Tenant Ledger",
    subtitle: `${tenant?.name ?? ""} (${tenant?.code ?? ""}) — ${acc.label}, ${dateLabel(from)} to ${dateLabel(to)}`,
    filters,
    values,
    sections: [
      {
        cols: [{ label: "Date" }, { label: "Voucher" }, { label: "Month" }, { label: "Description" }, { label: "Debit", kind: "money" }, { label: "Credit", kind: "money" }, { label: "Balance", kind: "money" }],
        rows: out,
        totals: [null, null, null, "Closing balance", sum(rows, "dr"), sum(rows, "cr"), bal],
      },
    ],
  };
};

const receivables: Builder = (req, db) => {
  const asof = dateParam(req, "asof", todayIso());
  const asofMonth = asof.slice(0, 7);
  const rows = db
    .prepare<[string], { tenant_id: number; billing_month: string | null; bal: number }>(
      `SELECT tenant_id, billing_month, SUM(dr - cr) AS bal FROM v_entries
       WHERE account_code = 'AR' AND date <= ? AND tenant_id IS NOT NULL
       GROUP BY tenant_id, billing_month HAVING SUM(dr - cr) <> 0`,
    )
    .all(asof);
  const deposits = db
    .prepare<[string], { tenant_id: number; adv: number; sec: number }>(
      `SELECT tenant_id,
              SUM(CASE WHEN account_code IN ('ADVR','ADV') THEN cr - dr ELSE 0 END) AS adv,
              SUM(CASE WHEN account_code = 'SECR' THEN cr - dr ELSE 0 END) AS sec
       FROM v_entries WHERE date <= ? AND tenant_id IS NOT NULL GROUP BY tenant_id`,
    )
    .all(asof);
  const dep = new Map(deposits.map((d) => [d.tenant_id, d]));
  const tenants = db.prepare<[], { id: number; code: string; name: string; mobile: string }>("SELECT id, code, name, mobile FROM tenants ORDER BY name").all();
  const buckets = new Map<number, number[]>();
  for (const r of rows) {
    const age = r.billing_month ? Math.max(0, monthDiff(r.billing_month, asofMonth)) : 3;
    const b = buckets.get(r.tenant_id) ?? [0, 0, 0, 0];
    b[Math.min(age, 3)]! += r.bal;
    buckets.set(r.tenant_id, b);
  }
  const totals = [0, 0, 0, 0, 0, 0, 0, 0];
  const out: Cell[][] = [];
  for (const t of tenants) {
    const b = buckets.get(t.id) ?? [0, 0, 0, 0];
    const due = b.reduce((s, x) => s + x, 0);
    const d = dep.get(t.id);
    if (!due && !d?.adv && !d?.sec) continue;
    const net = due - (d?.adv ?? 0);
    const vals = [b[0]!, b[1]!, b[2]!, b[3]!, due, d?.adv ?? 0, net, d?.sec ?? 0];
    vals.forEach((v, i) => (totals[i]! += v));
    out.push([link(t.name, `/reports/tenant-ledger?tenant=${t.id}`), t.mobile, ...vals.map((v) => v || null)]);
  }
  return {
    title: "Accounts Receivable & Aging",
    subtitle: `As of ${dateLabel(asof)} — aging by billing month`,
    filters: [{ name: "asof", label: "As of", kind: "asof" }],
    values: { asof },
    sections: [
      {
        cols: [
          { label: "Tenant" }, { label: "Mobile" },
          { label: "Current month", kind: "money" }, { label: "1 month", kind: "money" }, { label: "2 months", kind: "money" }, { label: "3+ months", kind: "money" },
          { label: "Total due", kind: "money" }, { label: "Advance held", kind: "money" }, { label: "Net of advance", kind: "money" }, { label: "Security held", kind: "money" },
        ],
        rows: out,
        totals: ["Total", null, ...totals],
        empty: "No outstanding balances.",
      },
    ],
  };
};

function accountBalances(db: DB, from: string, to: string) {
  return db
    .prepare<[string, string], { code: string; name: string; statement: string; type: string; report_serial: number; dr: number; cr: number }>(
      `SELECT a.code, a.name, a.statement, a.type, a.report_serial, COALESCE(SUM(e.dr), 0) AS dr, COALESCE(SUM(e.cr), 0) AS cr
       FROM accounts a JOIN v_entries e ON e.account_code = a.code
       WHERE e.date BETWEEN ? AND ?
       GROUP BY a.code HAVING SUM(e.dr) <> 0 OR SUM(e.cr) <> 0
       ORDER BY CASE a.type WHEN 'Asset' THEN 1 WHEN 'Liabilities' THEN 2 WHEN 'Equity' THEN 3 WHEN 'Income' THEN 4 ELSE 5 END, a.report_serial, a.code`,
    )
    .all(from, to);
}

const trialBalance: Builder = (req, db) => {
  const asof = dateParam(req, "asof", todayIso());
  const rows = accountBalances(db, "0000-01-01", asof);
  let tdr = 0;
  let tcr = 0;
  const out: Cell[][] = rows.map((r) => {
    const bal = r.dr - r.cr;
    const d = bal > 0 ? bal : 0;
    const c = bal < 0 ? -bal : 0;
    tdr += d;
    tcr += c;
    return [link(r.code, `/reports/account-ledger?account=${encodeURIComponent(r.code)}&to=${asof}`), r.name, r.type, d || null, c || null];
  });
  return {
    title: "Trial Balance",
    subtitle: `As of ${dateLabel(asof)}`,
    filters: [{ name: "asof", label: "As of", kind: "asof" }],
    values: { asof },
    sections: [{ cols: [{ label: "Code" }, { label: "Account" }, { label: "Type" }, { label: "Debit", kind: "money" }, { label: "Credit", kind: "money" }], rows: out, totals: ["Total", null, null, tdr, tcr] }],
    note: tdr === tcr ? undefined : "Warning: debits and credits do not match.",
  };
};

const incomeStatement: Builder = (req, db) => {
  const from = dateParam(req, "from", `${todayIso().slice(0, 4)}-01-01`);
  const to = dateParam(req, "to", todayIso());
  const rows = accountBalances(db, from, to).filter((r) => r.type === "Income" || r.type === "Expenses");
  const income = rows.filter((r) => r.type === "Income");
  const expenses = rows.filter((r) => r.type === "Expenses");
  const ti = income.reduce((s, r) => s + r.cr - r.dr, 0);
  const te = expenses.reduce((s, r) => s + r.dr - r.cr, 0);
  const cols: Col[] = [{ label: "Code" }, { label: "Account" }, { label: "Amount", kind: "money" }];
  return {
    title: "Income Statement",
    subtitle: `${dateLabel(from)} to ${dateLabel(to)}`,
    filters: [{ name: "from", label: "From", kind: "from" }, { name: "to", label: "To", kind: "to" }],
    values: { from, to },
    sections: [
      { heading: "Income", cols, rows: income.map((r) => [r.code, r.name, r.cr - r.dr]), totals: ["Total income", null, ti] },
      { heading: "Expenses", cols, rows: expenses.map((r) => [r.code, r.name, r.dr - r.cr]), totals: ["Total expenses", null, te] },
      { cols: [{ label: "" }, { label: "" }, { label: "", kind: "money" }], rows: [], totals: [ti - te >= 0 ? "Net surplus" : "Net deficit", null, ti - te] },
    ],
  };
};

const balanceSheet: Builder = (req, db) => {
  const asof = dateParam(req, "asof", todayIso());
  const rows = accountBalances(db, "0000-01-01", asof);
  const pick = (t: string, sign: 1 | -1) => rows.filter((r) => r.type === t).map((r) => ({ ...r, amt: sign * (r.dr - r.cr) }));
  const assets = pick("Asset", 1);
  const liabilities = pick("Liabilities", -1);
  const equity = pick("Equity", -1);
  const earnings = rows.filter((r) => r.type === "Income" || r.type === "Expenses").reduce((s, r) => s + r.cr - r.dr, 0);
  const ta = assets.reduce((s, r) => s + r.amt, 0);
  const tl = liabilities.reduce((s, r) => s + r.amt, 0);
  const te = equity.reduce((s, r) => s + r.amt, 0) + earnings;
  const cols: Col[] = [{ label: "Code" }, { label: "Account" }, { label: "Amount", kind: "money" }];
  const toRows = (list: typeof assets): Cell[][] => list.map((r) => [link(r.code, `/reports/account-ledger?account=${encodeURIComponent(r.code)}&to=${asof}`), r.name, r.amt]);
  return {
    title: "Balance Sheet",
    subtitle: `As of ${dateLabel(asof)}`,
    filters: [{ name: "asof", label: "As of", kind: "asof" }],
    values: { asof },
    sections: [
      { heading: "Assets", cols, rows: toRows(assets), totals: ["Total assets", null, ta] },
      { heading: "Liabilities", cols, rows: toRows(liabilities), totals: ["Total liabilities", null, tl] },
      { heading: "Equity", cols, rows: [...toRows(equity), [null, "Accumulated surplus (income − expenses)", earnings]], totals: ["Total equity", null, te] },
      { cols: [{ label: "" }, { label: "" }, { label: "", kind: "money" }], rows: [], totals: ["Liabilities + equity", null, tl + te] },
    ],
    note: ta === tl + te ? undefined : "Warning: assets do not equal liabilities + equity.",
  };
};

const accountLedger: Builder = (req, db) => {
  const accounts = db.prepare<[], { code: string; name: string; type: string }>("SELECT code, name, type FROM accounts ORDER BY code").all();
  const code = queryStr(req, "account");
  const acc = accounts.find((a) => a.code.toUpperCase() === code.toUpperCase());
  const from = dateParam(req, "from", firstOfMonth());
  const to = dateParam(req, "to", todayIso());
  const filters: Filter[] = [
    { name: "account", label: "Account", kind: "account", options: accounts.map((a) => ({ value: a.code, label: `${a.code} — ${a.name}` })) },
    { name: "from", label: "From", kind: "from" },
    { name: "to", label: "To", kind: "to" },
  ];
  const values = { account: acc?.code ?? "", from, to };
  if (!acc) return { title: "Account Ledger", filters, values, sections: [], ready: false };
  const creditNature = ["Liabilities", "Equity", "Income"].includes(acc.type);
  const opening = db.prepare<[string, string], { b: number | null }>("SELECT SUM(dr - cr) AS b FROM v_entries WHERE account_code = ? AND date < ?").get(acc.code, from)?.b ?? 0;
  const rows = db
    .prepare<[string, string, string], { voucher_id: number; voucher_no: string; date: string; description: string; tenant: string | null; dr: number; cr: number }>(
      `SELECT e.voucher_id, e.voucher_no, e.date, e.description, t.name AS tenant, e.dr, e.cr
       FROM v_entries e LEFT JOIN tenants t ON t.id = e.tenant_id
       WHERE e.account_code = ? AND e.date BETWEEN ? AND ? ORDER BY e.date, e.voucher_id, e.line_no`,
    )
    .all(acc.code, from, to);
  const sign = creditNature ? -1 : 1;
  let bal = opening;
  const out: Cell[][] = [[null, null, null, "Opening balance", null, null, sign * opening]];
  for (const r of rows) {
    bal += r.dr - r.cr;
    out.push([dateLabel(r.date), link(r.voucher_no, `/vouchers/${r.voucher_id}`), r.tenant, r.description, r.dr || null, r.cr || null, sign * bal]);
  }
  return {
    title: "Account Ledger",
    subtitle: `${acc.code} — ${acc.name}, ${dateLabel(from)} to ${dateLabel(to)}${creditNature ? " (credit balance shown positive)" : ""}`,
    filters,
    values,
    sections: [
      {
        cols: [{ label: "Date" }, { label: "Voucher" }, { label: "Tenant" }, { label: "Description" }, { label: "Debit", kind: "money" }, { label: "Credit", kind: "money" }, { label: "Balance", kind: "money" }],
        rows: out,
        totals: [null, null, null, "Closing balance", sum(rows, "dr"), sum(rows, "cr"), sign * bal],
      },
    ],
  };
};

const collections: Builder = (req, db) => {
  const from = dateParam(req, "from", todayIso());
  const to = dateParam(req, "to", todayIso());
  const rows = db
    .prepare<[string, string], { id: number; voucher_no: string; date: string; tenant: string; payment_method: string; reference: string; dues: number; adv: number; sec: number; total: number }>(
      `SELECT v.id, v.voucher_no, v.date, t.name AS tenant, v.payment_method, v.reference,
              SUM(CASE WHEN e.account_code = 'AR' THEN e.cr ELSE 0 END) AS dues,
              SUM(CASE WHEN e.account_code = 'ADVR' THEN e.cr ELSE 0 END) AS adv,
              SUM(CASE WHEN e.account_code = 'SECR' THEN e.cr ELSE 0 END) AS sec,
              SUM(e.dr) AS total
       FROM vouchers v JOIN entries e ON e.voucher_id = v.id LEFT JOIN tenants t ON t.id = v.tenant_id
       WHERE v.type = 'COLLECTION' AND v.void = 0 AND v.date BETWEEN ? AND ?
       GROUP BY v.id ORDER BY v.date, v.id`,
    )
    .all(from, to);
  const cash = rows.filter((r) => r.payment_method !== "BAN").reduce((s, r) => s + r.total, 0);
  const bank = rows.filter((r) => r.payment_method === "BAN").reduce((s, r) => s + r.total, 0);
  return {
    title: "Collection Report",
    subtitle: `${dateLabel(from)} to ${dateLabel(to)}`,
    filters: [{ name: "from", label: "From", kind: "from" }, { name: "to", label: "To", kind: "to" }],
    values: { from, to },
    sections: [
      {
        cols: [{ label: "Date" }, { label: "Receipt" }, { label: "Tenant" }, { label: "Method" }, { label: "Reference" }, { label: "Against dues", kind: "money" }, { label: "Advance", kind: "money" }, { label: "Security", kind: "money" }, { label: "Total", kind: "money" }],
        rows: rows.map((r) => [dateLabel(r.date), link(r.voucher_no, `/collections/${r.id}/receipt`), r.tenant, r.payment_method === "BAN" ? "Bank" : "Cash", r.reference, r.dues || null, r.adv || null, r.sec || null, r.total]),
        totals: ["Total", null, null, null, null, sum(rows, "dues"), sum(rows, "adv"), sum(rows, "sec"), sum(rows, "total")],
        empty: "No collections in this period.",
      },
      { heading: "By method", cols: [{ label: "Method" }, { label: "Amount", kind: "money" }], rows: [["Cash", cash], ["Bank / cheque", bank]], totals: ["Total", cash + bank] },
    ],
  };
};

const ownerStatement: Builder = (req, db) => {
  const month = monthParam(req);
  const rows = db
    .prepare<[string, string], {
      owner_id: number | null; owner: string | null; comm_rent_pct: number | null; comm_service_pct: number | null;
      tenant_id: number; tenant: string; rent: number; service: number; utilities: number; other: number; billed: number; collected: number;
    }>(
      `WITH bills AS (
         SELECT e.tenant_id,
                SUM(CASE WHEN e.account_code = 'REN' THEN e.cr - e.dr ELSE 0 END) AS rent,
                SUM(CASE WHEN e.account_code = 'SER' THEN e.cr - e.dr ELSE 0 END) AS service,
                SUM(CASE WHEN e.account_code IN ('GAS','WAT','ELE') THEN e.cr - e.dr ELSE 0 END) AS utilities,
                SUM(CASE WHEN e.account_code NOT IN ('REN','SER','GAS','WAT','ELE','AR','ADV') THEN e.cr - e.dr ELSE 0 END) AS other,
                SUM(CASE WHEN e.account_code = 'AR' THEN e.dr ELSE 0 END) AS billed
         FROM v_entries e WHERE e.voucher_type = 'BILL' AND e.billing_month = ? GROUP BY e.tenant_id
       ), coll AS (
         SELECT tenant_id, SUM(cr) AS collected FROM v_entries
         WHERE account_code = 'AR' AND voucher_type = 'COLLECTION' AND billing_month = ? GROUP BY tenant_id
       )
       SELECT COALESCE(p.owner_id, l.owner_id) AS owner_id, o.name AS owner, o.comm_rent_pct, o.comm_service_pct,
              t.id AS tenant_id, t.name AS tenant, b.rent, b.service, b.utilities, b.other, b.billed, COALESCE(c.collected, 0) AS collected
       FROM bills b JOIN tenants t ON t.id = b.tenant_id
       LEFT JOIN properties p ON p.id = t.property_id
       LEFT JOIN locations l ON l.id = p.location_id
       LEFT JOIN owners o ON o.id = COALESCE(p.owner_id, l.owner_id)
       LEFT JOIN coll c ON c.tenant_id = t.id
       ORDER BY o.name, t.name`,
    )
    .all(month, month);
  const groups = new Map<string, typeof rows>();
  for (const r of rows) {
    const key = r.owner ?? "(No owner assigned)";
    groups.set(key, [...(groups.get(key) ?? []), r]);
  }
  const cols: Col[] = [
    { label: "Tenant" }, { label: "Rent", kind: "money" }, { label: "Service", kind: "money" }, { label: "Utilities", kind: "money" }, { label: "Other", kind: "money" },
    { label: "Total billed", kind: "money" }, { label: "Collected", kind: "money" }, { label: "Commission", kind: "money" }, { label: "Payable to owner", kind: "money" },
  ];
  const sections: Section[] = [...groups.entries()].map(([owner, list]) => {
    const t = [0, 0, 0, 0, 0, 0, 0, 0];
    const out = list.map((r) => {
      const commission = Math.round(r.rent * (r.comm_rent_pct ?? 0) + r.service * (r.comm_service_pct ?? 0));
      const payable = r.rent + r.service - commission;
      const vals = [r.rent, r.service, r.utilities, r.other, r.billed, r.collected, commission, payable];
      vals.forEach((v, i) => (t[i]! += v));
      return [link(r.tenant, `/reports/tenant-ledger?tenant=${r.tenant_id}`), ...vals] as Cell[];
    });
    const first = list[0];
    const rate = first ? ` — commission ${((first.comm_rent_pct ?? 0) * 100).toFixed(1)}% rent, ${((first.comm_service_pct ?? 0) * 100).toFixed(1)}% service` : "";
    return { heading: `${owner}${rate}`, cols, rows: out, totals: ["Total", ...t] };
  });
  return {
    title: "Property Owner Statement",
    subtitle: `Billing month ${monthLabel(month)}`,
    filters: [{ name: "month", label: "Month", kind: "month" }],
    values: { month },
    sections: sections.length ? sections : [{ cols, rows: [], empty: "No bills for this month." }],
    note: "Commission = owner's rent % × rent billed + service % × service charge billed. Payable to owner = rent + service − commission (utilities are passed through separately).",
  };
};

const deeds: Builder = (req, db) => {
  const within = Number(queryStr(req, "within") || "60");
  const today = todayIso();
  const rows = db
    .prepare<[], { id: number; code: string; name: string; mobile: string; property: string | null; owner: string | null; agreement_date: string | null; end_date: string | null }>(
      `SELECT t.id, t.code, t.name, t.mobile, p.code AS property, o.name AS owner, t.agreement_date, t.end_date
       FROM tenants t LEFT JOIN properties p ON p.id = t.property_id LEFT JOIN owners o ON o.id = p.owner_id
       WHERE t.active = 1 ORDER BY t.end_date IS NULL, t.end_date`,
    )
    .all();
  const expired: Cell[][] = [];
  const soon: Cell[][] = [];
  const later: Cell[][] = [];
  const none: Cell[][] = [];
  for (const r of rows) {
    const base = [link(r.name, `/tenants/${r.id}`), r.mobile, r.property, r.owner, dateLabel(r.agreement_date)];
    if (!r.end_date) {
      none.push([...base, null, "No deed end date"]);
      continue;
    }
    const days = daysBetween(today, r.end_date);
    const row = [...base, dateLabel(r.end_date), days < 0 ? `Expired ${describeDays(days)} ago` : `${describeDays(days)} remaining`];
    if (days < 0) expired.push(row);
    else if (days <= within) soon.push(row);
    else later.push(row);
  }
  const cols: Col[] = [{ label: "Tenant" }, { label: "Mobile" }, { label: "Property" }, { label: "Owner" }, { label: "Agreement" }, { label: "Ends" }, { label: "Status" }];
  return {
    title: "Deed / Agreement Expiry",
    subtitle: `As of ${dateLabel(today)}`,
    filters: [{ name: "within", label: "Expiring within", kind: "select", options: ["30", "60", "90", "180", "365"].map((v) => ({ value: v, label: `${v} days` })) }],
    values: { within: String(within) },
    sections: [
      { heading: `Already expired (${expired.length})`, cols, rows: expired, empty: "None." },
      { heading: `Expiring within ${within} days (${soon.length})`, cols, rows: soon, empty: "None." },
      { heading: `Valid beyond ${within} days (${later.length})`, cols, rows: later, empty: "None." },
      { heading: `No deed end date (${none.length})`, cols, rows: none, empty: "None." },
    ],
  };
};

const vacant: Builder = (_req, db) => {
  const rows = db
    .prepare<[], { id: number; code: string; name: string; type: string; location: string | null; owner: string | null; monthly_rent: number; service_charge: number }>(
      `SELECT p.id, p.code, p.name, p.type, l.name AS location, o.name AS owner, p.monthly_rent, p.service_charge
       FROM properties p LEFT JOIN locations l ON l.id = p.location_id LEFT JOIN owners o ON o.id = p.owner_id
       WHERE p.active = 1 AND NOT EXISTS (SELECT 1 FROM tenants t WHERE t.property_id = p.id AND t.active = 1)
       ORDER BY p.code`,
    )
    .all();
  return {
    title: "Vacant Properties",
    filters: [],
    values: {},
    sections: [
      {
        cols: [{ label: "Code" }, { label: "Property" }, { label: "Type" }, { label: "Location" }, { label: "Owner" }, { label: "Rent", kind: "money" }, { label: "Service", kind: "money" }],
        rows: rows.map((r) => [link(r.code, `/properties/${r.id}`), r.name, r.type, r.location, r.owner, r.monthly_rent, r.service_charge]),
        empty: "No vacant properties — every active property has an active tenant.",
      },
    ],
  };
};

const billingStatus: Builder = (req, db) => {
  const month = monthParam(req);
  const rows = db
    .prepare<[string], { id: number; code: string; name: string; property: string | null; bill_id: number | null; voucher_no: string | null; total: number | null }>(
      `SELECT t.id, t.code, t.name, p.code AS property, v.id AS bill_id, v.voucher_no,
              (SELECT SUM(dr) FROM entries e WHERE e.voucher_id = v.id AND e.account_code = 'AR') AS total
       FROM tenants t LEFT JOIN properties p ON p.id = t.property_id
       LEFT JOIN vouchers v ON v.tenant_id = t.id AND v.type = 'BILL' AND v.void = 0 AND v.billing_month = ?
       WHERE t.active = 1 ORDER BY v.id IS NOT NULL, t.name`,
    )
    .all(month);
  const unbilled = rows.filter((r) => !r.bill_id);
  const billed = rows.filter((r) => r.bill_id);
  const cols: Col[] = [{ label: "Tenant" }, { label: "Code" }, { label: "Property" }, { label: "Bill" }, { label: "Amount", kind: "money" }];
  return {
    title: "Billed / Not Billed",
    subtitle: monthLabel(month),
    filters: [{ name: "month", label: "Month", kind: "month" }],
    values: { month },
    sections: [
      { heading: `Not billed (${unbilled.length})`, cols, rows: unbilled.map((r) => [r.name, r.code, r.property, link("Create bill", `/bills/new?tenant=${r.id}&month=${month}`), null]), empty: "Every active tenant is billed." },
      { heading: `Billed (${billed.length})`, cols, rows: billed.map((r) => [r.name, r.code, r.property, link(r.voucher_no ?? "", `/bills/${r.bill_id}/print`), r.total]), totals: ["Total", null, null, null, sum(billed, "total")] },
    ],
  };
};

const tenantGlance: Builder = (req, db): Report => {
  const tenantId = idParam(req.query["tenant"]);
  const filters = [tenantFilter(db)];
  const values = { tenant: tenantId ? String(tenantId) : "" };
  if (!tenantId) return { title: "Tenant at a Glance", filters, values, sections: [], ready: false };
  const t = db
    .prepare<[number], Record<string, string | number | null>>(
      `SELECT t.*, p.code AS property_code, p.name AS property_name, o.name AS owner
       FROM tenants t LEFT JOIN properties p ON p.id = t.property_id LEFT JOIN owners o ON o.id = p.owner_id WHERE t.id = ?`,
    )
    .get(tenantId);
  if (!t) return { title: "Tenant at a Glance", filters, values, sections: [], ready: false };
  const bal = db
    .prepare<[number], { ar: number; adv: number; sec: number; billed: number; paid: number }>(
      `SELECT COALESCE(SUM(CASE WHEN account_code = 'AR' THEN dr - cr END), 0) AS ar,
              COALESCE(SUM(CASE WHEN account_code IN ('ADVR','ADV') THEN cr - dr END), 0) AS adv,
              COALESCE(SUM(CASE WHEN account_code = 'SECR' THEN cr - dr END), 0) AS sec,
              COALESCE(SUM(CASE WHEN account_code = 'AR' AND voucher_type = 'BILL' THEN dr END), 0) AS billed,
              COALESCE(SUM(CASE WHEN voucher_type = 'COLLECTION' THEN dr END), 0) AS paid
       FROM v_entries WHERE tenant_id = ?`,
    )
    .get(tenantId) ?? { ar: 0, adv: 0, sec: 0, billed: 0, paid: 0 };
  const months = db
    .prepare<[number], { billing_month: string; billed: number; paid: number }>(
      `SELECT billing_month, SUM(CASE WHEN voucher_type = 'BILL' THEN dr - cr ELSE 0 END) AS billed,
              SUM(CASE WHEN voucher_type <> 'BILL' THEN cr - dr ELSE 0 END) AS paid
       FROM v_entries WHERE tenant_id = ? AND account_code = 'AR' AND billing_month IS NOT NULL
       GROUP BY billing_month ORDER BY billing_month DESC LIMIT 24`,
    )
    .all(tenantId);
  const end = typeof t["end_date"] === "string" ? t["end_date"] : null;
  const days = end ? daysBetween(todayIso(), end) : null;
  return {
    title: "Tenant at a Glance",
    subtitle: `${String(t["name"])} (${String(t["code"])})`,
    filters,
    values,
    sections: [
      {
        heading: "Profile",
        cols: [{ label: "Field" }, { label: "Value" }],
        rows: [
          ["Mobile", t["mobile"] ?? null],
          ["Property", t["property_code"] ? `${String(t["property_code"])} — ${String(t["property_name"])}` : null],
          ["Owner", t["owner"] ?? null],
          ["Agreement", `${dateLabel(t["agreement_date"] as string | null)} → ${dateLabel(end)}`],
          ["Deed status", days === null ? "No end date" : days < 0 ? `Expired ${describeDays(days)} ago` : `${describeDays(days)} remaining`],
        ],
      },
      {
        heading: "Balances",
        cols: [{ label: "Item" }, { label: "Amount", kind: "money" }],
        rows: [
          ["Monthly rent", Number(t["monthly_rent"])],
          ["Service charge", Number(t["service_charge"])],
          ["Total billed (all time)", bal.billed],
          ["Total paid (all time)", bal.paid],
          [link("Outstanding dues", `/reports/tenant-ledger?tenant=${tenantId}`), bal.ar],
          [link("Advance held", `/reports/tenant-ledger?tenant=${tenantId}&account=ADV`), bal.adv],
          [link("Security deposit held", `/reports/tenant-ledger?tenant=${tenantId}&account=SECR`), bal.sec],
        ],
      },
      {
        heading: "Last 24 months",
        cols: [{ label: "Month" }, { label: "Billed", kind: "money" }, { label: "Paid / adjusted", kind: "money" }, { label: "Due", kind: "money" }],
        rows: months.map((m) => [monthLabel(m.billing_month), m.billed, m.paid, m.billed - m.paid || null]),
        empty: "No bills yet.",
      },
    ],
  };
};

const REPORTS: Record<string, { title: string; group: string; build: Builder; description: string }> = {
  "tenant-glance": { title: "Tenant at a Glance", group: "Tenants", build: tenantGlance, description: "Profile, balances and monthly history for one tenant." },
  "tenant-ledger": { title: "Tenant Ledger", group: "Tenants", build: tenantLedger, description: "Receivable, advance or security ledger for a tenant." },
  receivables: { title: "Receivable & Aging", group: "Tenants", build: receivables, description: "Outstanding dues per tenant with aging, net of advance." },
  "billing-status": { title: "Billed / Not Billed", group: "Tenants", build: billingStatus, description: "Which active tenants are billed for a month." },
  deeds: { title: "Deed Expiry", group: "Tenants", build: deeds, description: "Agreements expired or expiring soon." },
  vacant: { title: "Vacant Properties", group: "Properties", build: vacant, description: "Active properties with no active tenant." },
  "owner-statement": { title: "Owner Statement", group: "Properties", build: ownerStatement, description: "Owner-wise monthly billing, commission and payable." },
  collections: { title: "Collection Report", group: "Accounts", build: collections, description: "Daily / period collections by method." },
  "account-ledger": { title: "Account Ledger", group: "Accounts", build: accountLedger, description: "General ledger for any account (cash book, bank book…)." },
  "trial-balance": { title: "Trial Balance", group: "Accounts", build: trialBalance, description: "All account balances as of a date." },
  "income-statement": { title: "Income Statement", group: "Accounts", build: incomeStatement, description: "Income and expenses for a period." },
  "balance-sheet": { title: "Balance Sheet", group: "Accounts", build: balanceSheet, description: "Assets, liabilities and equity as of a date." },
};

export function reportsRouter(): Router {
  const router = Router();
  router.get("/reports", requirePerm("reports"), (_req, res) => {
    const groups = new Map<string, Array<{ key: string; title: string; description: string }>>();
    for (const [key, r] of Object.entries(REPORTS)) groups.set(r.group, [...(groups.get(r.group) ?? []), { key, title: r.title, description: r.description }]);
    res.render("reports/index", { title: "Reports", groups: [...groups.entries()] });
  });
  router.get("/reports/:key", requirePerm("reports"), (req, res) => {
    const def = REPORTS[String(req.params["key"])];
    if (!def) return res.status(404).render("error", { title: "Not found", message: "Unknown report." });
    const report = def.build(req, getDb());
    res.render("reports/report", { title: report.title, report, key: req.params["key"], addMonths });
  });
  return router;
}
