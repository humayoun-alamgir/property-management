import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { InvoiceDoc } from "@/components/documents";
import { Alert } from "@/components/ui";
import { requirePerm } from "@/server/auth";
import { getDb } from "@/server/db";
import { param, type SearchParams, toId } from "@/server/form";
import { buildInvoice } from "@/server/services/documents";

type Props = { params: Promise<{ id: string }>; searchParams: SearchParams };

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const id = toId((await params).id);
  const inv = id ? buildInvoice(getDb(), id) : null;
  return { title: inv ? `Bill ${inv.voucher.voucher_no}` : "Not found" };
}

export default async function PrintBillPage({ params, searchParams }: Props) {
  await requirePerm("bill_entry");
  const id = toId((await params).id);
  const inv = id ? buildInvoice(getDb(), id) : null;
  if (!inv) notFound();
  const sp = await searchParams;
  return (
    <>
      {param(sp["created"]) === "1" && <Alert kind="ok" className="no-print doc-alert">Bill saved.</Alert>}
      <InvoiceDoc inv={inv} copies={param(sp["copies"]) === "1" ? 1 : 2} pageBreak={false} />
    </>
  );
}
