import type { Metadata } from "next";
import Form from "next/form";
import Link from "next/link";
import { Icon, PageHead } from "@/components/ui";
import { currentMonth, dateLabel, isMonth, money, monthLabel } from "@/lib/format";
import { requirePerm } from "@/server/auth";
import { billsForMonth } from "@/server/bills";
import { param, type SearchParams } from "@/server/form";

export const metadata: Metadata = { title: "Bills" };

export default async function BillsPage({ searchParams }: { searchParams: SearchParams }) {
  await requirePerm("bill_entry");
  const m = param((await searchParams)["month"]);
  const month = isMonth(m) ? m : currentMonth();
  const rows = billsForMonth(month);
  const total = rows.reduce((s, r) => s + (r.void ? 0 : (r.total ?? 0)), 0);
  return (
    <>
      <PageHead section="/bills" title={`Bills — ${monthLabel(month)}`}>
        <Form className="inline" action="/bills">
          <input type="month" name="month" defaultValue={month} aria-label="Month" />
          <button className="btn secondary">
            <Icon name="filter" />
            Show
          </button>
        </Form>
        <a className="btn secondary" href={`/bills/print?month=${month}`}>
          <Icon name="printer" />
          Print all
        </a>
        <Link className="btn secondary" href={`/reports/billing-status?month=${month}`}>
          Not billed
        </Link>
        <Link className="btn" href={`/bills/new?month=${month}`}>
          <Icon name="plus" />
          New bill
        </Link>
      </PageHead>
      <div className="card table-wrap">
        <table>
          <thead>
            <tr>
              <th>Bill no</th>
              <th>Date</th>
              <th>Tenant</th>
              <th className="num">Bill total</th>
              <th className="num">Adv. adjusted</th>
              <th />
            </tr>
          </thead>
          <tbody>
            {rows.length === 0 && (
              <tr>
                <td colSpan={6} className="empty-cell">No bills for this month.</td>
              </tr>
            )}
            {rows.map((r) => (
              <tr key={r.id} className={r.void ? "void" : ""}>
                <td>
                  <Link href={`/vouchers/${r.id}`}>{r.voucher_no}</Link> {r.void ? <span className="badge void">void</span> : null}
                </td>
                <td className="nowrap">{dateLabel(r.date)}</td>
                <td>
                  {r.name} <span className="muted">({r.code})</span>
                </td>
                <td className="num">{money(r.total)}</td>
                <td className="num">{r.adjusted ? money(r.adjusted) : ""}</td>
                <td className="actions">
                  <a href={`/bills/${r.id}/print`}>
                    <Icon name="printer" className="ico-sm" />
                    Print
                  </a>
                </td>
              </tr>
            ))}
          </tbody>
          <tfoot>
            <tr>
              <td colSpan={3}>Total (excluding void)</td>
              <td className="num">{money(total)}</td>
              <td colSpan={2} />
            </tr>
          </tfoot>
        </table>
      </div>
    </>
  );
}
