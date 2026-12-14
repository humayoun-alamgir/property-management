import type { Metadata } from "next";
import Form from "next/form";
import Link from "next/link";
import { notFound } from "next/navigation";
import { AutoSubmitSelect, PrintButton } from "@/components/client";
import { Alert, Empty, Icon, PageHead } from "@/components/ui";
import { dateLabel, money, num, todayIso } from "@/lib/format";
import { requirePerm } from "@/server/auth";
import { getDb } from "@/server/db";
import { param, type SearchParams } from "@/server/form";
import { type Cell, type Kind, reportList, runReport } from "@/server/reports";

type Props = { params: Promise<{ key: string }>; searchParams: SearchParams };

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const key = (await params).key;
  return { title: reportList().find((r) => r.key === key)?.title ?? "Not found" };
}

function format(c: string | number | null, kind: Kind | undefined): string {
  if (c === null || c === "") return "";
  if (kind === "money") return money(Number(c));
  if (kind === "num") return num(Number(c));
  return String(c);
}

function CellView({ c, kind }: { c: Cell; kind: Kind | undefined }) {
  if (c !== null && typeof c === "object") return <Link href={c.href}>{c.kind ? format(c.text, c.kind) : String(c.text)}</Link>;
  return <>{format(c, kind)}</>;
}

const isNum = (kind: Kind | undefined) => kind === "money" || kind === "num";

export default async function ReportPage({ params, searchParams }: Props) {
  const user = await requirePerm("reports");
  const key = (await params).key;
  const sp = await searchParams;
  const query = Object.fromEntries(Object.keys(sp).map((k) => [k, param(sp[k])]));
  const report = runReport(key, query, getDb());
  if (!report) notFound();
  return (
    <>
      <PageHead section="/reports" title={report.title} subtitle={report.subtitle}>
        <Link className="btn secondary no-print" href="/reports">All reports</Link>
        <PrintButton className="btn secondary no-print" />
      </PageHead>
      {report.filters.length > 0 && (
        <Form className="card inline filter-bar no-print" action={`/reports/${key}`}>
          {report.filters.map((f) => {
            const v = report.values[f.name] ?? "";
            const wide = f.kind === "tenant" || f.kind === "account";
            const id = `f_${f.name}`;
            return (
              <div key={f.name} className="field" style={wide ? { minWidth: 280, flex: 1 } : undefined}>
                <label htmlFor={id}>{f.label}</label>
                {f.options ? (
                  wide ? (
                    <AutoSubmitSelect id={id} name={f.name} defaultValue={v}>
                      <option value="">— choose —</option>
                      {f.options.map((o) => (
                        <option key={o.value} value={o.value}>{o.label}</option>
                      ))}
                    </AutoSubmitSelect>
                  ) : (
                    <select id={id} name={f.name} defaultValue={v}>
                      {f.options.map((o) => (
                        <option key={o.value} value={o.value}>{o.label}</option>
                      ))}
                    </select>
                  )
                ) : (
                  <input id={id} type={f.kind === "month" ? "month" : "date"} name={f.name} defaultValue={v} />
                )}
              </div>
            );
          })}
          <div className="field">
            <button className="btn" type="submit">
              <Icon name="filter" />
              Show
            </button>
          </div>
        </Form>
      )}
      {report.ready === false && (
        <div className="card">
          <Empty icon="filter">Choose the options above to run this report.</Empty>
        </div>
      )}
      {report.note && <Alert kind="warn" small>{report.note}</Alert>}
      {report.sections.map((s, si) => (
        <div key={si}>
          {s.heading && <h2 className="section-title">{s.heading}</h2>}
          <div className="card table-wrap">
            <table>
              {(s.rows.length > 0 || !s.totals) && (
                <thead>
                  <tr>
                    {s.cols.map((c, i) => (
                      <th key={i} className={isNum(c.kind) ? "num" : ""}>{c.label}</th>
                    ))}
                  </tr>
                </thead>
              )}
              <tbody>
                {s.rows.length === 0 && s.empty && (
                  <tr>
                    <td colSpan={s.cols.length} className="empty-cell">{s.empty}</td>
                  </tr>
                )}
                {s.rows.map((row, ri) => (
                  <tr key={ri}>
                    {row.map((c, i) => {
                      const kind = s.cols[i]?.kind;
                      return (
                        <td key={i} className={isNum(kind) ? "num" : ""}>
                          <CellView c={c} kind={kind} />
                        </td>
                      );
                    })}
                  </tr>
                ))}
              </tbody>
              {s.totals && (
                <tfoot>
                  <tr>
                    {s.totals.map((c, i) => {
                      const kind = s.cols[i]?.kind;
                      return (
                        <td key={i} className={isNum(kind) ? "num" : ""}>
                          {c !== null && typeof c === "object" ? String(c.text) : format(c, kind)}
                        </td>
                      );
                    })}
                  </tr>
                </tfoot>
              )}
            </table>
          </div>
        </div>
      ))}
      <p className="small muted">
        Generated {dateLabel(todayIso())} by {user.username}
      </p>
    </>
  );
}
