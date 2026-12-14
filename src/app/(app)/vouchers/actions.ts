"use server";

import { redirect } from "next/navigation";
import { isIsoDate } from "@/lib/format";
import { requirePerm } from "@/server/auth";
import { getDb } from "@/server/db";
import { type ActionState, all, FormError, moneyValue, str, toId } from "@/server/form";
import { LedgerError, type LineInput, postVoucher, voidVoucher } from "@/server/services/ledger";

export async function postJournalAction(_prev: ActionState, fd: FormData): Promise<ActionState> {
  const user = await requirePerm("journal");
  let id: number;
  try {
    const date = str(fd, "date");
    if (!isIsoDate(date)) throw new FormError("Enter a valid date.");
    const narration = str(fd, "narration");
    if (!narration) throw new FormError("Enter a narration.");
    const tenantRaw = str(fd, "tenant");
    const tenantId = tenantRaw ? toId(tenantRaw) : null;
    if (tenantRaw && !tenantId) throw new FormError("Invalid tenant.");
    const accounts = all(fd, "account");
    const drs = all(fd, "dr");
    const crs = all(fd, "cr");
    const descs = all(fd, "description");
    const lines: LineInput[] = accounts
      .map((account, i) => ({ account, dr: drs[i] ?? "", cr: crs[i] ?? "", description: descs[i] ?? "" }))
      .filter((l) => l.account !== "" || l.dr !== "" || l.cr !== "")
      .map((l, i) => {
        if (!l.account) throw new FormError(`Line ${i + 1}: choose an account.`);
        return { account: l.account, dr: moneyValue(l.dr, `Line ${i + 1} debit`), cr: moneyValue(l.cr, `Line ${i + 1} credit`), description: l.description || narration };
      });
    const type = str(fd, "type") === "OPENING" ? "OPENING" : "JOURNAL";
    id = postVoucher(getDb(), { type, date, tenantId, narration, reference: str(fd, "reference"), createdBy: user.id }, lines).id;
  } catch (err) {
    if (err instanceof FormError || err instanceof LedgerError) return { error: err.message };
    throw err;
  }
  redirect(`/vouchers/${id}?created=1`);
}

export async function voidVoucherAction(id: number, _prev: ActionState, fd: FormData): Promise<ActionState> {
  const user = await requirePerm("bill_edit");
  const reason = str(fd, "reason");
  if (!reason) return { error: "Enter a reason for voiding the voucher." };
  try {
    voidVoucher(getDb(), id, user.id, reason);
  } catch (err) {
    if (err instanceof LedgerError) return { error: err.message };
    throw err;
  }
  redirect(`/vouchers/${id}`);
}
