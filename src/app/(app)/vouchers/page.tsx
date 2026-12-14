import type { Metadata } from "next";
import Form from "next/form";
import Link from "next/link";
import { Icon, PageHead } from "@/components/ui";
import { dateLabel, isIsoDate, money, monthLabel, todayIso } from "@/lib/format";
import { can, requirePerm } from "@/server/auth";
import { getDb } from "@/server/db";
import { param, type SearchParams } from "@/server/form";
import { VOUCHER_LABEL, type VoucherType } from "@/server/services/ledger";

export const metadata: Metadata = { title: "Vouchers" };

const TYPES: VoucherType[] = ["BILL", "COLLECTION", "JOURNAL", "OPENING"];
const TONE: Record<VoucherType, string> = { BILL: "blue", COLLECTION: "green", JOURNAL: "amber", OPENING: "navy" };

interface Row {
  id: number;
  voucher_no: string;
  type: VoucherType;
  date: string;
  billing_month: string | null;
  narration: string;
  void: number;
  tenant: string | null;
  amount: number | null;
}

export default async function VouchersPage({ searchParams }: { searchParams: SearchParams }) {
  const user = await requirePerm("reports");
  const sp = await searchParams;
  const from = isIsoDate(param(sp["from"])) ? param(sp["from"]) : `${todayIso().slice(0, 8)}01`;
  const to = isIsoDate(param(sp["to"])) ? param(sp["to"]) : todayIso();
  const type = TYPES.find((t) => t === param(sp["type"])) ?? "";
  const q = param(sp["q"]);
  const rows = getDb()
    .prepare<{ from: string; to: string; type: string; q: string; like: string }, Row>(
      `SELECT v.id, v.voucher_no, v.type, v.date, v.billing_month, v.narration, v.void, t.name AS tenant,
              (SELECT SUM(dr) FROM entries e WHERE e.voucher_id = v.id) AS amount
       FROM vouchers v LEFT JOIN tenants t ON t.id = v.tenant_id
       WHERE v.date BETWEEN @from AND @to
         AND (@type = '' OR v.type = @type)
         AND (@q = '' OR v.voucher_no LIKE @like OR v.narration LIKE @like OR t.name LIKE @like OR v.reference LIKE @like)
       ORDER BY v.date DESC, v.id DESC LIMIT 1000`,
    )
    .all({ from, to, type, q, like: `%${q}%` });
  return (
    <>
      <PageHead section="/vouchers" title="Vouchers">
        {can(user, "journal") && (
          <Link className="btn" href="/vouchers/new">
            <Icon name="plus" />
            Journal / expense entry
          </Link>
        )}
      </PageHead>
      <Form className="card inline filter-bar" action="/vouchers">
        <div className="field">
          <label htmlFor="from">From</label>
          <input id="from" type="date" name="from" defaultValue={from} />
        </div>
        <div className="field">
          <label htmlFor="to">To</label>
          <input id="to" type="date" name="to" defaultValue={to} />
        </div>
        <div className="field">
          <label htmlFor="type">Type</label>
          <select id="type" name="type" defaultValue={type}>
            <option value="">All</option>
            {TYPES.map((t) => (
              <option key={t} value={t}>
                {VOUCHER_LABEL[t]}
              </option>
            ))}
          </select>
        </div>
        <div className="field" style={{ flex: 1, minWidth: 200 }}>
          <label htmlFor="q">Search</label>
          <input id="q" name="q" defaultValue={q} placeholder="Voucher no, tenant, narration, reference" />
        </div>
        <div className="field">
          <button className="btn secondary">
            <Icon name="filter" />
            Filter
          </button>
        </div>
      </Form>
      <div className="card table-wrap">
        <table>
          <thead>
            <tr>
              <th>Voucher</th>
              <th>Type</th>
              <th>Date</th>
              <th>Tenant</th>
              <th>Narration</th>
              <th className="num">Amount</th>
            </tr>
          </thead>
          <tbody>
            {rows.length === 0 && (
              <tr>
                <td colSpan={6} className="empty-cell">No vouchers found.</td>
              </tr>
            )}
            {rows.map((r) => (
              <tr key={r.id} className={r.void ? "void" : ""}>
                <td className="nowrap">
                  <Link href={`/vouchers/${r.id}`}>{r.voucher_no}</Link> {r.void ? <span className="badge void">void</span> : null}
                </td>
                <td>
                  <span className={`badge tone-${TONE[r.type]}`}>{VOUCHER_LABEL[r.type]}</span>
                </td>
                <td className="nowrap">{dateLabel(r.date)}</td>
                <td>{r.tenant ?? ""}</td>
                <td>
                  {r.narration}
                  {r.billing_month ? ` (${monthLabel(r.billing_month)})` : ""}
                </td>
                <td className="num">{money(r.amount)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </>
  );
}
