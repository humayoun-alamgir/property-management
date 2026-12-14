import { getDb } from "@/server/db";
import { currentMonth, todayIso } from "@/lib/format";

export interface DashboardData {
  month: string;
  today: string;
  stats: {
    tenants: number;
    properties: number;
    vacant: number;
    receivable: number;
    billedThisMonth: number;
    billsThisMonth: number;
    collectedThisMonth: number;
    collectedToday: number;
    cash: number;
    bank: number;
  };
  expiring: Array<{ id: number; name: string; end_date: string }>;
  topDues: Array<{ id: number; name: string; due: number }>;
  recent: Array<{ id: number; voucher_no: string; type: string; date: string; narration: string; amount: number }>;
}

export function dashboardData(): DashboardData {
  const db = getDb();
  const month = currentMonth();
  const today = todayIso();
  const n = (sql: string, ...params: unknown[]) => db.prepare<unknown[], { n: number | null }>(sql).get(...params)?.n ?? 0;
  return {
    month,
    today,
    stats: {
      tenants: n("SELECT COUNT(*) AS n FROM tenants WHERE active = 1"),
      properties: n("SELECT COUNT(*) AS n FROM properties WHERE active = 1"),
      vacant: n("SELECT COUNT(*) AS n FROM properties p WHERE p.active = 1 AND NOT EXISTS (SELECT 1 FROM tenants t WHERE t.property_id = p.id AND t.active = 1)"),
      receivable: n("SELECT SUM(dr - cr) AS n FROM v_entries WHERE account_code = 'AR'"),
      billedThisMonth: n("SELECT SUM(dr) AS n FROM v_entries WHERE account_code = 'AR' AND voucher_type = 'BILL' AND billing_month = ?", month),
      billsThisMonth: n("SELECT COUNT(*) AS n FROM vouchers WHERE type = 'BILL' AND void = 0 AND billing_month = ?", month),
      collectedThisMonth: n("SELECT SUM(dr) AS n FROM v_entries WHERE voucher_type = 'COLLECTION' AND account_code IN ('CAS','BAN') AND substr(date, 1, 7) = ?", month),
      collectedToday: n("SELECT SUM(dr) AS n FROM v_entries WHERE voucher_type = 'COLLECTION' AND account_code IN ('CAS','BAN') AND date = ?", today),
      cash: n("SELECT SUM(dr - cr) AS n FROM v_entries WHERE account_code = 'CAS'"),
      bank: n("SELECT SUM(dr - cr) AS n FROM v_entries WHERE account_code = 'BAN'"),
    },
    expiring: db
      .prepare<[string], { id: number; name: string; end_date: string }>(
        "SELECT id, name, end_date FROM tenants WHERE active = 1 AND end_date IS NOT NULL AND end_date <= date(?, '+60 days') ORDER BY end_date LIMIT 10",
      )
      .all(today),
    topDues: db
      .prepare<[], { id: number; name: string; due: number }>(
        `SELECT t.id, t.name, SUM(e.dr - e.cr) AS due FROM v_entries e JOIN tenants t ON t.id = e.tenant_id
         WHERE e.account_code = 'AR' GROUP BY t.id HAVING due > 0 ORDER BY due DESC LIMIT 10`,
      )
      .all(),
    recent: db
      .prepare<[], { id: number; voucher_no: string; type: string; date: string; narration: string; amount: number }>(
        `SELECT v.id, v.voucher_no, v.type, v.date, v.narration, (SELECT SUM(dr) FROM entries e WHERE e.voucher_id = v.id) AS amount
         FROM vouchers v WHERE v.void = 0 ORDER BY v.id DESC LIMIT 8`,
      )
      .all(),
  };
}
