import type { DB } from "../db.ts";
import { monthLabel } from "../lib/format.ts";
import { LedgerError, postVoucher, receivableByMonth, type LineInput } from "./ledger.ts";

export interface CollectionForm {
  tenantId: number;
  date: string;
  method: "CAS" | "BAN";
  reference: string;
  /** Applied to outstanding bills oldest first; any excess is held as advance. */
  againstDues: number;
  advance: number;
  security: number;
  narration: string;
}

export function saveCollection(db: DB, form: CollectionForm, userId: number): { id: number; voucherNo: string } {
  const tenant = db.prepare<[number], { name: string }>("SELECT name FROM tenants WHERE id = ?").get(form.tenantId);
  if (!tenant) throw new LedgerError("Tenant not found.");
  const total = form.againstDues + form.advance + form.security;
  if (total <= 0) throw new LedgerError("Enter an amount to collect.");

  const lines: LineInput[] = [
    { account: form.method, dr: total, cr: 0, description: `Collection from ${tenant.name}` },
  ];

  let remaining = form.againstDues;
  for (const due of receivableByMonth(db, form.tenantId)) {
    if (remaining <= 0) break;
    if (due.balance <= 0) continue;
    const applied = Math.min(remaining, due.balance);
    lines.push({
      account: "AR",
      dr: 0,
      cr: applied,
      billingMonth: due.billing_month || null,
      description: due.billing_month ? `Collection against bill of ${monthLabel(due.billing_month)}` : "Collection against dues",
    });
    remaining -= applied;
  }
  const advance = form.advance + remaining; // excess over dues becomes advance
  if (advance > 0) {
    lines.push({
      account: "ADVR",
      dr: 0,
      cr: advance,
      billingMonth: null,
      description: remaining > 0 && form.advance === 0 ? "Excess collection kept as advance" : "Advance received",
    });
  }
  if (form.security > 0) {
    lines.push({ account: "SECR", dr: 0, cr: form.security, billingMonth: null, description: "Security deposit received" });
  }

  return postVoucher(
    db,
    {
      type: "COLLECTION",
      date: form.date,
      tenantId: form.tenantId,
      narration: form.narration || `Received from ${tenant.name}`,
      paymentMethod: form.method,
      reference: form.reference,
      createdBy: userId,
    },
    lines,
  );
}
