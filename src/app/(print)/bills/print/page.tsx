import type { Metadata } from "next";
import { InvoiceDoc } from "@/components/documents";
import { currentMonth, isMonth } from "@/lib/format";
import { requirePerm } from "@/server/auth";
import { billIdsForMonth } from "@/server/bills";
import { getDb } from "@/server/db";
import { param, type SearchParams } from "@/server/form";
import { buildInvoice, type Invoice } from "@/server/services/documents";

export const metadata: Metadata = { title: "Print Bills" };

export default async function PrintMonthPage({ searchParams }: { searchParams: SearchParams }) {
  await requirePerm("bill_entry");
  const sp = await searchParams;
  const m = param(sp["month"]);
  const month = isMonth(m) ? m : currentMonth();
  const db = getDb();
  const invoices = billIdsForMonth(month)
    .map((id) => buildInvoice(db, id))
    .filter((x): x is Invoice => x !== null);
  const copies = param(sp["copies"]) === "2" ? 2 : 1;
  if (!invoices.length) return <div className="doc"><p>No bills to print.</p></div>;
  return invoices.map((inv, i) => <InvoiceDoc key={inv.voucher.id} inv={inv} copies={copies} pageBreak={i < invoices.length - 1} />);
}
