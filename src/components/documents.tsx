/* eslint-disable @next/next/no-img-element -- printed documents use the plain logo image */
import { Fragment } from "react";
import { dateLabel, money, monthLabel, num } from "@/lib/format";
import type { Invoice, Receipt } from "@/server/services/documents";

function DocHead({ copy, name, lines }: { copy?: string; name: string; lines: string[] }) {
  return (
    <div className="doc-head">
      {copy ? <span className="copy-label">{copy}</span> : null}
      <img className="doc-logo" src="/logo.png" alt="" />
      <div className="doc-head-text">
        <div className="name">{name}</div>
        {lines.filter(Boolean).map((l, i) => (
          <div key={i} className="small">
            {l}
          </div>
        ))}
      </div>
    </div>
  );
}

const contactLine = (address: string, mobile: string) => `${address}${mobile ? ` · ${mobile}` : ""}`;

/** One bill, printed in `copies` parts (tenant + office copy). */
export function InvoiceDoc({ inv, copies, pageBreak }: { inv: Invoice; copies: 1 | 2; pageBreak: boolean }) {
  const t = inv.tenant;
  const s = inv.settings;
  const v = inv.voucher;
  return (
    <div className={`doc${pageBreak ? " page" : ""}`}>
      {Array.from({ length: copies }, (_, c) => (
        <Fragment key={c}>
          {c > 0 && <div className="cut" />}
          <DocHead
            copy={copies > 1 ? (c === 0 ? "Tenant copy" : "Office copy") : undefined}
            name={t.bill_header_name || s.bill_header_name || s.business_name}
            lines={[t.bill_header_authorization || s.bill_header_authorization, s.business_note, contactLine(s.business_address, s.business_mobile)]}
          />
          <div className="doc-title">
            RENT &amp; UTILITY BILL — {monthLabel(v.billing_month).toUpperCase()} {v.void ? <span className="badge void">VOID</span> : null}
          </div>
          <div className="doc-meta">
            <div>Bill no: <strong>{v.voucher_no}</strong></div>
            <div>Date: <strong>{dateLabel(v.date)}</strong></div>
            <div>Tenant: <strong>{t.name}</strong> ({t.code})</div>
            <div>Mobile: {t.mobile}</div>
            <div>Property: {t.property_name ?? ""}</div>
            <div>Address: {t.property_address ?? ""}</div>
          </div>
          <table>
            <thead>
              <tr>
                <th>Particulars</th>
                <th className="num">Prev. reading</th>
                <th className="num">Curr. reading</th>
                <th className="num">Units</th>
                <th className="num">Rate</th>
                <th className="num">Amount (Tk)</th>
              </tr>
            </thead>
            <tbody>
              {inv.charges.map((e) => {
                const metered = e.reading_curr !== null;
                return (
                  <tr key={e.id}>
                    <td>{e.label}</td>
                    <td className="num">{metered ? num(e.reading_prev) : ""}</td>
                    <td className="num">{metered ? num(e.reading_curr) : ""}</td>
                    <td className="num">{metered ? num((e.reading_curr ?? 0) - (e.reading_prev ?? 0)) : ""}</td>
                    <td className="num">{metered && e.unit_rate ? money(e.unit_rate) : ""}</td>
                    <td className="num">{money(e.cr)}</td>
                  </tr>
                );
              })}
            </tbody>
            <tfoot>
              <tr>
                <td colSpan={5}>Total bill for the month</td>
                <td className="num">{money(inv.total)}</td>
              </tr>
              {inv.advanceAdjusted ? (
                <tr>
                  <td colSpan={5}>Less: adjusted from advance</td>
                  <td className="num">({money(inv.advanceAdjusted)})</td>
                </tr>
              ) : null}
              <tr>
                <td colSpan={5}>Previous due</td>
                <td className="num">{money(inv.previousDue)}</td>
              </tr>
              <tr>
                <td colSpan={5}>Total payable</td>
                <td className="num">{money(inv.totalPayable)}</td>
              </tr>
            </tfoot>
          </table>
          <div className="words">In words: {inv.words}</div>
          <div className="small muted" style={{ marginTop: 6 }}>
            Advance balance: {money(inv.advanceBalance)} · Security deposit held: {money(inv.securityBalance)}
          </div>
          {s.bill_footer ? <div className="small" style={{ marginTop: 6 }}>{s.bill_footer}</div> : null}
          <div className="sign">
            <span>Tenant&apos;s signature</span>
            <span>Authorized signature</span>
          </div>
        </Fragment>
      ))}
    </div>
  );
}

export function ReceiptDoc({ r }: { r: Receipt }) {
  const t = r.tenant;
  const s = r.settings;
  const v = r.voucher;
  return (
    <div className="doc">
      {[0, 1].map((c) => (
        <Fragment key={c}>
          {c > 0 && <div className="cut" />}
          <DocHead copy={c === 0 ? "Tenant copy" : "Office copy"} name={t.bill_header_name || s.bill_header_name || s.business_name} lines={[contactLine(s.business_address, s.business_mobile)]} />
          <div className="doc-title">MONEY RECEIPT {v.void ? <span className="badge void">VOID</span> : null}</div>
          <div className="doc-meta">
            <div>Receipt no: <strong>{v.voucher_no}</strong></div>
            <div>Date: <strong>{dateLabel(v.date)}</strong></div>
            <div>Received from: <strong>{t.name}</strong> ({t.code})</div>
            <div>Property: {t.property_name ?? ""}</div>
            <div>
              Received in: {r.methodLabel}
              {v.reference ? ` · Ref: ${v.reference}` : ""}
            </div>
            <div>{s.receipt_description}</div>
          </div>
          <table>
            <thead>
              <tr>
                <th>Particulars</th>
                <th className="num">Amount (Tk)</th>
              </tr>
            </thead>
            <tbody>
              {r.lines.map((l) => (
                <tr key={l.id}>
                  <td>{l.label}</td>
                  <td className="num">{money(l.cr)}</td>
                </tr>
              ))}
            </tbody>
            <tfoot>
              <tr>
                <td>Total received</td>
                <td className="num">{money(r.total)}</td>
              </tr>
            </tfoot>
          </table>
          <div className="words">In words: {r.words}</div>
          <div className="small muted" style={{ marginTop: 6 }}>Remaining due after this receipt: {money(r.dueAfter)}</div>
          <div className="sign">
            <span>Received by</span>
            <span>Authorized signature</span>
          </div>
        </Fragment>
      ))}
    </div>
  );
}
