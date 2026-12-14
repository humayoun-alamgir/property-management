import type { Metadata } from "next";
import Form from "next/form";
import Link from "next/link";
import { ActionForm, AutoSubmitSelect, BillTotals, SubmitButton } from "@/components/client";
import { Alert, PageHead } from "@/components/ui";
import { currentMonth, dateLabel, isIsoDate, isMonth, money, moneyInput, monthLabel, todayIso } from "@/lib/format";
import { requirePerm } from "@/server/auth";
import { billAccounts, tenantOptions } from "@/server/bills";
import { getDb } from "@/server/db";
import { param, type SearchParams, toId } from "@/server/form";
import { type BillDraft, buildBillDraft } from "@/server/services/billing";
import { LedgerError } from "@/server/services/ledger";
import { saveBillAction } from "../actions";

export const metadata: Metadata = { title: "Bill Entry" };

const FORM_ID = "bill-form";

export default async function NewBillPage({ searchParams }: { searchParams: SearchParams }) {
  await requirePerm("bill_entry");
  const sp = await searchParams;
  const tenantId = toId(param(sp["tenant"]));
  const m = param(sp["month"]);
  const d = param(sp["date"]);
  const month = isMonth(m) ? m : currentMonth();
  const date = isIsoDate(d) ? d : todayIso();
  const db = getDb();
  let draft: BillDraft | null = null;
  let loadError = "";
  if (tenantId) {
    try {
      draft = buildBillDraft(db, tenantId, month, date);
    } catch (err) {
      if (!(err instanceof LedgerError)) throw err;
      loadError = err.message;
    }
  }
  const tenants = tenantOptions(db);
  const accounts = billAccounts(db);

  return (
    <>
      <PageHead section="/bills" title="Bill Entry">
        <Link className="btn secondary" href="/bills">
          Bills by month
        </Link>
      </PageHead>
      {loadError && <Alert kind="error">{loadError}</Alert>}
      <Form action="/bills/new" className="card inline filter-bar">
        <div className="field" style={{ minWidth: 280, flex: 1 }}>
          <label htmlFor="t">Tenant</label>
          <AutoSubmitSelect id="t" name="tenant" required defaultValue={tenantId ? String(tenantId) : ""}>
            <option value="">— choose tenant —</option>
            {tenants.map((t) => (
              <option key={t.id} value={t.id}>
                {t.name} ({t.code}
                {t.property ? ` · ${t.property}` : ""})
              </option>
            ))}
          </AutoSubmitSelect>
        </div>
        <div className="field">
          <label htmlFor="m">Billing month</label>
          <input id="m" type="month" name="month" defaultValue={month} required />
        </div>
        <div className="field">
          <label htmlFor="d">Bill date</label>
          <input id="d" type="date" name="date" defaultValue={date} required />
        </div>
        <div className="field">
          <button className="btn secondary" type="submit">Load</button>
        </div>
      </Form>

      {draft && <BillEntry key={`${draft.tenant.id}-${draft.month}-${draft.date}`} draft={draft} accounts={accounts} />}
    </>
  );
}

function BillEntry({ draft, accounts }: { draft: BillDraft; accounts: Array<{ code: string; name: string }> }) {
  const t = draft.tenant;
  const money2 = (n: number, blank = false) => moneyInput(n, blank);
  const extras = [0, 1, 2].map((i) => draft.extras[i] ?? { account: "", amount: 0, description: "" });
  return (
    <>
      {draft.existingBillId && (
        <Alert kind="warn">
          {t.name} already has a bill for {monthLabel(draft.month)}. <a href={`/bills/${draft.existingBillId}/print`}>View it</a> — to change it, void that bill first, then enter it again.
        </Alert>
      )}
      <ActionForm action={saveBillAction} id={FORM_ID} className="card">
        <input type="hidden" name="tenant" value={t.id} />
        <input type="hidden" name="month" value={draft.month} />
        <input type="hidden" name="date" value={draft.date} />
        <div className="bill-summary">
          <div>
            <strong>{t.name}</strong> ({t.code}) · {t.billing_type}
          </div>
          <div>
            Bill for <strong>{monthLabel(draft.month)}</strong> dated {dateLabel(draft.date)}
          </div>
          <div className="muted">
            {t.property_name || "No property"}
            {t.location_name ? ` · ${t.location_name}` : ""}
            {t.owner_name ? ` · Owner: ${t.owner_name}` : ""}
          </div>
          <div className="muted">
            Previous due: <strong>{money(draft.previousDue)}</strong> · Advance held: <strong>{money(draft.advBalance)}</strong>
          </div>
        </div>
        <div className="table-wrap">
          <table className="bill-table">
            <thead>
              <tr>
                <th>Item</th>
                <th className="num">Previous</th>
                <th className="num">Current</th>
                <th className="num">Units</th>
                <th className="num">Rate</th>
                <th className="num">Amount</th>
              </tr>
            </thead>
            <tbody>
              <AmountRow label="Monthly rent" name="rent" value={money2(draft.rent)} />
              <AmountRow label="Service charge" name="service" value={money2(draft.service)} />
              <AmountRow label="Gas bill" name="gas" value={money2(draft.gas)} />
              {draft.elec.map((m) => (
                <tr key={m.meter}>
                  <td>Electricity{draft.elec.length > 1 ? ` — meter ${m.meter}` : ""}</td>
                  <td className="num"><input className="num" name={`elec_prev_${m.meter}`} defaultValue={m.prev} inputMode="numeric" /></td>
                  <td className="num"><input className="num" name={`elec_curr_${m.meter}`} defaultValue={m.curr} inputMode="numeric" autoFocus={m.meter === 1} /></td>
                  <td className="num" data-out={`elec_units_${m.meter}`}>0</td>
                  <td className="num"><input className="money" name={`elec_rate_${m.meter}`} defaultValue={money2(m.rate)} inputMode="decimal" /></td>
                  <td className="num" data-out={`elec_amount_${m.meter}`}>0.00</td>
                </tr>
              ))}
              <tr>
                <td>Water (metered)</td>
                <td className="num"><input className="num" name="water_prev" defaultValue={draft.water.prev} inputMode="numeric" /></td>
                <td className="num"><input className="num" name="water_curr" defaultValue={draft.water.curr} inputMode="numeric" /></td>
                <td className="num" data-out="water_units">0</td>
                <td className="num"><input className="money" name="water_rate" defaultValue={money2(draft.water.rate)} inputMode="decimal" /></td>
                <td className="num" data-out="water_amount">0.00</td>
              </tr>
              <tr>
                <td>Water / sewerage fixed</td>
                <td colSpan={4} className="muted small">added to the water line</td>
                <td className="num"><input className="money" name="sewerage" defaultValue={money2(draft.water.sewerage)} inputMode="decimal" /></td>
              </tr>
              {extras.map((x, i) => (
                <tr key={i}>
                  <td>
                    <select name="extra_account" aria-label="Other charge account" defaultValue={x.account}>
                      <option value="">Other charge…</option>
                      {accounts.map((a) => (
                        <option key={a.code} value={a.code}>{a.name}</option>
                      ))}
                    </select>
                  </td>
                  <td colSpan={4}><input name="extra_desc" defaultValue={x.description} placeholder="Description (optional)" /></td>
                  <td className="num"><input className="money" name="extra_amount" defaultValue={money2(x.amount, true)} inputMode="decimal" /></td>
                </tr>
              ))}
              <AmountRow label="VAT" name="vat" value={money2(draft.vat, true)} />
            </tbody>
            <tfoot>
              <tr>
                <td colSpan={5}>Total bill</td>
                <td className="num bill-total" data-out="total">0.00</td>
              </tr>
              <tr>
                <td colSpan={5}>
                  Less: adjusted from advance <span className="muted small">(balance {money(draft.advBalance)})</span>
                </td>
                <td className="num"><input className="money" name="adv_adjust" defaultValue={money2(draft.advAdjust, true)} inputMode="decimal" /></td>
              </tr>
              <tr>
                <td colSpan={5}>Net bill for the month</td>
                <td className="num" data-out="net">0.00</td>
              </tr>
              <tr>
                <td colSpan={5}>Total payable incl. previous due</td>
                <td className="num bill-total" data-out="payable">0.00</td>
              </tr>
            </tfoot>
          </table>
        </div>
        <div className="field" style={{ marginTop: 12 }}>
          <label htmlFor="n">Narration (optional)</label>
          <input id="n" name="narration" defaultValue={draft.narration} />
        </div>
        <div className="btn-row form-actions">
          <SubmitButton icon="printer" disabled={draft.existingBillId !== null}>Save bill &amp; print</SubmitButton>
        </div>
        <BillTotals formId={FORM_ID} previousDue={draft.previousDue / 100} />
      </ActionForm>
    </>
  );
}

function AmountRow({ label, name, value }: { label: string; name: string; value: string }) {
  return (
    <tr>
      <td>{label}</td>
      <td colSpan={4} />
      <td className="num">
        <input className="money" name={name} defaultValue={value} inputMode="decimal" />
      </td>
    </tr>
  );
}
