import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { ReceiptDoc } from "@/components/documents";
import { Alert } from "@/components/ui";
import { requirePerm } from "@/server/auth";
import { getDb } from "@/server/db";
import { param, type SearchParams, toId } from "@/server/form";
import { buildReceipt } from "@/server/services/documents";

type Props = { params: Promise<{ id: string }>; searchParams: SearchParams };

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const id = toId((await params).id);
  const r = id ? buildReceipt(getDb(), id) : null;
  return { title: r ? `Money Receipt ${r.voucher.voucher_no}` : "Not found" };
}

export default async function ReceiptPage({ params, searchParams }: Props) {
  await requirePerm("collection");
  const id = toId((await params).id);
  const receipt = id ? buildReceipt(getDb(), id) : null;
  if (!receipt) notFound();
  return (
    <>
      {param((await searchParams)["created"]) === "1" && <Alert kind="ok" className="no-print doc-alert">Collection saved.</Alert>}
      <ReceiptDoc r={receipt} />
    </>
  );
}
