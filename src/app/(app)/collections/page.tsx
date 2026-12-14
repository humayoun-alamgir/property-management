import type { Metadata } from "next";
import Form from "next/form";
import Link from "next/link";
import { Icon, PageHead } from "@/components/ui";
import { dateLabel, isIsoDate, money, todayIso } from "@/lib/format";
import { requirePerm } from "@/server/auth";
import { getDb } from "@/server/db";
import { param, type SearchParams } from "@/server/form";

export const metadata: Metadata = { title: "Collections" };

interface Row {
  id: number;
  voucher_no: string;
  date: string;
  payment_method: string | null;
  reference: string | null;
  void: number;
  code: string;
  name: string;
  amount: number | null;
}

export default async function CollectionsPage({ searchParams }: { searchParams: SearchParams }) {
  await requirePerm("collection");
  const sp = await searchParams;
  const from = isIsoDate(param(sp["from"])) ? param(sp["from"]) : `${todayIso().slice(0, 8)}01`;
  const to = isIsoDate(param(sp["to"])) ? param(sp["to"]) : todayIso();
  const rows = getDb()
    .prepare<[string, string], Row>(
      `SELECT v.id, v.voucher_no, v.date, v.payment_method, v.reference, v.void, t.code, t.name,
              (SELECT SUM(dr) FROM entries e WHERE e.voucher_id = v.id) AS amount
       FROM vouchers v JOIN tenants t ON t.id = v.tenant_id
       WHERE v.type = 'COLLECTION' AND v.date BETWEEN ? AND ?
       ORDER BY v.date DESC, v.id DESC`,
    )
    .all(from, to);
  const total = rows.reduce((s, r) => s + (r.void ? 0 : (r.amount ?? 0)), 0);
  return (
    <>
      <PageHead section="/collections" title="Collections">
        <Form className="inline" action="/collections">
          <input type="date" name="from" defaultValue={from} aria-label="From" />
          <input type="date" name="to" defaultValue={to} aria-label="To" />
          <button className="btn secondary">
            <Icon name="filter" />
            Show
          </button>
        </Form>
        <Link className="btn" href="/collections/new">
          <Icon name="plus" />
          New collection
        </Link>
      </PageHead>
      <div className="card table-wrap">
        <table>
          <thead>
            <tr>
              <th>Receipt</th>
              <th>Date</th>
              <th>Tenant</th>
              <th>Method</th>
              <th>Reference</th>
              <th className="num">Amount</th>
              <th />
            </tr>
          </thead>
          <tbody>
            {rows.length === 0 && (
              <tr>
                <td colSpan={7} className="empty-cell">No collections in this period.</td>
              </tr>
            )}
            {rows.map((r) => (
              <tr key={r.id} className={r.void ? "void" : ""}>
                <td>
                  <Link href={`/vouchers/${r.id}`}>{r.voucher_no}</Link> {r.void ? <span className="badge void">void</span> : null}
                </td>
                <td className="nowrap">{dateLabel(r.date)}</td>
                <td>{r.name}</td>
                <td>
                  <span className={`badge ${r.payment_method === "BAN" ? "tone-cyan" : "tone-green"}`}>{r.payment_method === "BAN" ? "Bank" : "Cash"}</span>
                </td>
                <td>{r.reference}</td>
                <td className="num">{money(r.amount)}</td>
                <td className="actions">
                  <a href={`/collections/${r.id}/receipt`}>
                    <Icon name="receipt" className="ico-sm" />
                    Receipt
                  </a>
                </td>
              </tr>
            ))}
          </tbody>
          <tfoot>
            <tr>
              <td colSpan={5}>Total (excluding void)</td>
              <td className="num">{money(total)}</td>
              <td />
            </tr>
          </tfoot>
        </table>
      </div>
    </>
  );
}
