import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { ActionForm, PrintButton, SubmitButton } from "@/components/client";
import { Alert, Flash, Icon, PageHead } from "@/components/ui";
import { dateLabel, money, monthLabel } from "@/lib/format";
import { can, requirePerm } from "@/server/auth";
import { getDb } from "@/server/db";
import { type SearchParams, toId } from "@/server/form";
import { getVoucher, VOUCHER_LABEL } from "@/server/services/ledger";
import { voidVoucherAction } from "../actions";

type Props = { params: Promise<{ id: string }>; searchParams: SearchParams };

function load(idParam: string) {
  const id = toId(idParam);
  return id ? getVoucher(getDb(), id) : null;
}

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const v = load((await params).id);
  return { title: v ? `${VOUCHER_LABEL[v.voucher.type]} ${v.voucher.voucher_no}` : "Not found" };
}

export default async function VoucherPage({ params, searchParams }: Props) {
  const user = await requirePerm("reports");
  const v = load((await params).id);
  if (!v) notFound();
  const db = getDb();
  const { voucher, entries } = v;
  const tenant = voucher.tenant_id ? db.prepare<[number], { id: number; code: string; name: string }>("SELECT id, code, name FROM tenants WHERE id = ?").get(voucher.tenant_id) : undefined;
  const names = new Map(db.prepare<[], { code: string; name: string }>("SELECT code, name FROM accounts").all().map((a) => [a.code.toUpperCase(), a.name]));
  const creator = voucher.created_by ? db.prepare<[number], { username: string }>("SELECT username FROM users WHERE id = ?").get(voucher.created_by)?.username : undefined;
  const dr = entries.reduce((s, e) => s + e.dr, 0);
  const cr = entries.reduce((s, e) => s + e.cr, 0);
  const label = VOUCHER_LABEL[voucher.type];
  return (
    <>
      <PageHead
        section="/vouchers"
        title={
          <>
            {label} {voucher.voucher_no} {voucher.void ? <span className="badge void">VOID</span> : null}
          </>
        }
        subtitle={
          <>
            {dateLabel(voucher.date)}
            {voucher.billing_month ? ` · ${monthLabel(voucher.billing_month)}` : ""}
            {tenant ? (
              <>
                {" · "}
                <Link href={`/reports/tenant-ledger?tenant=${tenant.id}`}>{tenant.name}</Link>
              </>
            ) : null}
          </>
        }
      >
        {voucher.type === "BILL" && (
          <a className="btn secondary" href={`/bills/${voucher.id}/print`}>
            <Icon name="printer" />
            Print bill
          </a>
        )}
        {voucher.type === "COLLECTION" && (
          <a className="btn secondary" href={`/collections/${voucher.id}/receipt`}>
            <Icon name="receipt" />
            Print receipt
          </a>
        )}
        <PrintButton />
      </PageHead>
      <Flash params={await searchParams} />
      {voucher.void ? (
        <Alert kind="error">
          Voided on {voucher.voided_at} — reason: {voucher.void_reason}. It is excluded from all balances and reports.
        </Alert>
      ) : null}
      <div className="card">
        <p>
          <strong>Narration:</strong> {voucher.narration}
          {voucher.reference ? ` · Ref: ${voucher.reference}` : ""}
        </p>
        <div className="table-wrap">
          <table>
            <thead>
              <tr>
                <th>#</th>
                <th>Account</th>
                <th>Description</th>
                <th>Month</th>
                <th className="num">Debit</th>
                <th className="num">Credit</th>
              </tr>
            </thead>
            <tbody>
              {entries.map((e) => (
                <tr key={e.id}>
                  <td>{e.line_no}</td>
                  <td className="nowrap">
                    <Link href={`/reports/account-ledger?account=${encodeURIComponent(e.account_code)}&to=${voucher.date}`}>{e.account_code}</Link>{" "}
                    <span className="muted small">{names.get(e.account_code.toUpperCase()) ?? ""}</span>
                  </td>
                  <td>
                    {e.description}
                    {e.reading_curr !== null ? (
                      <span className="muted small">
                        {" "}
                        (reading {e.reading_prev} → {e.reading_curr}
                        {e.unit_rate ? ` @ ${money(e.unit_rate)}` : ""})
                      </span>
                    ) : null}
                  </td>
                  <td className="nowrap">{monthLabel(e.billing_month)}</td>
                  <td className="num">{e.dr ? money(e.dr) : ""}</td>
                  <td className="num">{e.cr ? money(e.cr) : ""}</td>
                </tr>
              ))}
            </tbody>
            <tfoot>
              <tr>
                <td colSpan={4}>Total</td>
                <td className="num">{money(dr)}</td>
                <td className="num">{money(cr)}</td>
              </tr>
            </tfoot>
          </table>
        </div>
        <p className="small muted">
          Entered by {creator ?? "—"} on {voucher.created_at}
        </p>
      </div>
      {can(user, "bill_edit") && !voucher.void && (
        <ActionForm action={voidVoucherAction.bind(null, voucher.id)} confirm="Void this voucher? It will be removed from all balances." className="card inline no-print danger-zone">
          <div className="field" style={{ flex: 1, minWidth: 240 }}>
            <label htmlFor="reason">Void this voucher — reason *</label>
            <input id="reason" name="reason" required placeholder="e.g. wrong meter reading, will re-enter" />
          </div>
          <div className="field">
            <SubmitButton className="btn danger" icon="ban">
              Void voucher
            </SubmitButton>
          </div>
        </ActionForm>
      )}
    </>
  );
}
