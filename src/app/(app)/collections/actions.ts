"use server";

import { redirect } from "next/navigation";
import { isIsoDate } from "@/lib/format";
import { requirePerm } from "@/server/auth";
import { getDb } from "@/server/db";
import { type ActionState, FormError, moneyValue, str, toId } from "@/server/form";
import { saveCollection } from "@/server/services/collections";
import { LedgerError } from "@/server/services/ledger";

export async function saveCollectionAction(_prev: ActionState, fd: FormData): Promise<ActionState> {
  const user = await requirePerm("collection");
  let id: number;
  try {
    const tenantId = toId(str(fd, "tenant"));
    if (!tenantId) throw new FormError("Choose a tenant.");
    const date = str(fd, "date");
    if (!isIsoDate(date)) throw new FormError("Enter a valid date.");
    const method = str(fd, "method");
    if (method !== "CAS" && method !== "BAN") throw new FormError("Choose cash or bank.");
    id = saveCollection(
      getDb(),
      {
        tenantId,
        date,
        method,
        reference: str(fd, "reference"),
        againstDues: moneyValue(str(fd, "against_dues"), "Amount against dues"),
        advance: moneyValue(str(fd, "advance"), "Advance"),
        security: moneyValue(str(fd, "security"), "Security deposit"),
        narration: str(fd, "narration"),
      },
      user.id,
    ).id;
  } catch (err) {
    if (err instanceof FormError || err instanceof LedgerError) return { error: err.message };
    throw err;
  }
  redirect(`/collections/${id}/receipt?created=1`);
}
