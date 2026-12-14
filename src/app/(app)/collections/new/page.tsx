import type { Metadata } from "next";
import Form from "next/form";
import Link from "next/link";
import { ActionForm, AutoSubmitSelect, SubmitButton } from "@/components/client";
import { CardHead, Icon, PageHead } from "@/components/ui";
import { money, monthLabel, todayIso } from "@/lib/format";
import { requirePerm } from "@/server/auth";
import { tenantOptions } from "@/server/bills";
import { getDb } from "@/server/db";
import { param, type SearchParams, toId } from "@/server/form";
import { getTenantContext } from "@/server/services/billing";
import { advanceBalance, receivableByMonth, securityBalance } from "@/server/services/ledger";
import { saveCollectionAction } from "../actions";

export const metadata: Metadata = { title: "Collection Entry" };

export default async function NewCollectionPage({ searchParams }: { searchParams: SearchParams }) {
  await requirePerm("collection");
  const db = getDb();
  const tenantId = toId(param((await searchParams)["tenant"]));
  const tenant = tenantId ? getTenantContext(db, tenantId) : undefined;
  const dues = tenant ? receivableByMonth(db, tenant.id) : [];
  const totalDue = dues.reduce((s, d) => s + d.balance, 0);
  const tenants = tenantOptions(db);
  return (
    <>
      <PageHead section="/collections" title="Collection Entry">
        <Link className="btn secondary" href="/collections">
          Collections
        </Link>
      </PageHead>
      <Form action="/collections/new" className="card inline filter-bar">
        <div className="field" style={{ minWidth: 300, flex: 1 }}>
          <label htmlFor="t">Tenant</label>
          <AutoSubmitSelect id="t" name="tenant" required defaultValue={tenant ? String(tenant.id) : ""}>
            <option value="">— choose tenant —</option>
            {tenants.map((x) => (
              <option key={x.id} value={x.id}>
                {x.name} ({x.code}
                {x.property ? ` · ${x.property}` : ""})
              </option>
            ))}
          </AutoSubmitSelect>
        </div>
        <div className="field">
          <button className="btn secondary" type="submit">Load</button>
        </div>
      </Form>
      {tenant && (
        <div className="grid" key={tenant.id}>
          <div className="card">
            <CardHead icon="wallet" tone="red">Outstanding — {tenant.name}</CardHead>
            <table>
              <thead>
                <tr>
                  <th>Billing month</th>
                  <th className="num">Due</th>
                </tr>
              </thead>
              <tbody>
                {dues.length === 0 && (
                  <tr>
                    <td colSpan={2} className="empty-cell">No dues.</td>
                  </tr>
                )}
                {dues.map((d) => (
                  <tr key={d.billing_month ?? "other"}>
                    <td>{d.billing_month ? monthLabel(d.billing_month) : "Opening / other"}</td>
                    <td className="num">{money(d.balance)}</td>
                  </tr>
                ))}
              </tbody>
              <tfoot>
                <tr>
                  <td>Total due</td>
                  <td className="num">{money(totalDue)}</td>
                </tr>
              </tfoot>
            </table>
            <p className="small muted">
              Advance held: {money(advanceBalance(db, tenant.id))} · Security held: {money(securityBalance(db, tenant.id))}
            </p>
            <Link className="card-foot" href={`/reports/tenant-ledger?tenant=${tenant.id}`}>
              Open ledger <Icon name="arrow" />
            </Link>
          </div>
          <div>
            <ActionForm action={saveCollectionAction} className="card">
              <CardHead icon="cash" tone="green">Receive payment</CardHead>
              <input type="hidden" name="tenant" value={tenant.id} />
              <div className="form-grid">
                <div className="field">
                  <label htmlFor="date">Date *</label>
                  <input id="date" type="date" name="date" defaultValue={todayIso()} required />
                </div>
                <div className="field">
                  <label htmlFor="method">Received in *</label>
                  <select id="method" name="method" defaultValue="CAS">
                    <option value="CAS">Cash</option>
                    <option value="BAN">Bank / cheque / mobile banking</option>
                  </select>
                </div>
                <div className="field">
                  <label htmlFor="ref">Cheque / transaction ref</label>
                  <input id="ref" name="reference" />
                </div>
                <div className="field">
                  <label htmlFor="dues">Amount against dues</label>
                  <input id="dues" className="money" name="against_dues" defaultValue={totalDue > 0 ? (totalDue / 100).toFixed(2) : ""} inputMode="decimal" autoFocus />
                  <span className="help">Applied oldest month first; any excess is kept as advance.</span>
                </div>
                <div className="field">
                  <label htmlFor="adv">Advance received</label>
                  <input id="adv" className="money" name="advance" inputMode="decimal" />
                </div>
                <div className="field">
                  <label htmlFor="sec">Security deposit received</label>
                  <input id="sec" className="money" name="security" inputMode="decimal" />
                </div>
                <div className="field wide">
                  <label htmlFor="nar">Narration</label>
                  <input id="nar" name="narration" />
                </div>
              </div>
              <div className="btn-row form-actions">
                <SubmitButton icon="receipt">Save &amp; print receipt</SubmitButton>
              </div>
            </ActionForm>
          </div>
        </div>
      )}
    </>
  );
}
