import type { Metadata } from "next";
import Link from "next/link";
import { ActionForm, SubmitButton } from "@/components/client";
import { JournalLines } from "@/components/JournalLines";
import { Alert, PageHead } from "@/components/ui";
import { todayIso } from "@/lib/format";
import { requirePerm } from "@/server/auth";
import { tenantOptions } from "@/server/bills";
import { getDb } from "@/server/db";
import { postJournalAction } from "../actions";

export const metadata: Metadata = { title: "Journal Entry" };

export default async function JournalPage() {
  await requirePerm("journal");
  const db = getDb();
  const accounts = db.prepare<[], { code: string; name: string }>("SELECT code, name FROM accounts WHERE active = 1 ORDER BY code").all();
  const tenants = tenantOptions(db, false);
  return (
    <>
      <PageHead section="/vouchers/new" title="Journal / Expense Entry">
        <Link className="btn secondary" href="/vouchers">
          All vouchers
        </Link>
      </PageHead>
      <Alert kind="warn" small>
        Use this for expenses, payments to owners, utility bill payments, bank deposits, opening balances and any adjustment. Example — office rent paid in cash: <strong>Debit</strong> OFR (Office Rent),{" "}
        <strong>Credit</strong> CAS (Cash in Hand). Debits must equal credits.
      </Alert>
      <ActionForm action={postJournalAction} className="card">
        <div className="form-grid">
          <div className="field">
            <label htmlFor="date">Date *</label>
            <input id="date" type="date" name="date" defaultValue={todayIso()} required />
          </div>
          <div className="field">
            <label htmlFor="type">Voucher type</label>
            <select id="type" name="type" defaultValue="JOURNAL">
              <option value="JOURNAL">Journal voucher</option>
              <option value="OPENING">Opening balance</option>
            </select>
          </div>
          <div className="field">
            <label htmlFor="tenant">Tenant (optional)</label>
            <select id="tenant" name="tenant" defaultValue="">
              <option value="">—</option>
              {tenants.map((t) => (
                <option key={t.id} value={t.id}>
                  {t.name} ({t.code})
                </option>
              ))}
            </select>
            <span className="help">Needed for tenant-linked accounts (AR, ADVR, SECR).</span>
          </div>
          <div className="field">
            <label htmlFor="ref">Reference / cheque no</label>
            <input id="ref" name="reference" />
          </div>
          <div className="field wide">
            <label htmlFor="nar">Narration *</label>
            <input id="nar" name="narration" required />
          </div>
        </div>
        <JournalLines accounts={accounts} />
        <div className="btn-row form-actions">
          <SubmitButton icon="check">Post voucher</SubmitButton>
        </div>
      </ActionForm>
    </>
  );
}
