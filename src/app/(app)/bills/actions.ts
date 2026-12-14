"use server";

import { redirect } from "next/navigation";
import { requirePerm } from "@/server/auth";
import { parseBillForm } from "@/server/bills";
import { getDb } from "@/server/db";
import { type ActionState, FormError } from "@/server/form";
import { saveBill } from "@/server/services/billing";
import { LedgerError } from "@/server/services/ledger";

export async function saveBillAction(_prev: ActionState, fd: FormData): Promise<ActionState> {
  const user = await requirePerm("bill_entry");
  let id: number;
  try {
    id = saveBill(getDb(), parseBillForm(fd), user.id).id;
  } catch (err) {
    if (err instanceof FormError || err instanceof LedgerError) return { error: err.message };
    throw err;
  }
  redirect(`/bills/${id}/print?created=1`);
}
