import type { Metadata } from "next";
import Form from "next/form";
import Link from "next/link";
import { notFound } from "next/navigation";
import { Flash, Icon, PageHead } from "@/components/ui";
import { requirePerm } from "@/server/auth";
import { param, type SearchParams } from "@/server/form";
import { findResource, listRecords } from "@/server/masters";

type Props = { params: Promise<{ resource: string }>; searchParams: SearchParams };

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  return { title: findResource((await params).resource)?.title ?? "Not found" };
}

export default async function RecordListPage({ params, searchParams }: Props) {
  const r = findResource((await params).resource);
  if (!r) notFound();
  await requirePerm(r.perm);
  const sp = await searchParams;
  const q = param(sp["q"]);
  const { cols, rows } = listRecords(r, q);
  const numeric = (t: string) => t === "money" || t === "percent";
  return (
    <>
      <PageHead section={`/${r.key}`} title={r.title}>
        <Form className="inline" action={`/${r.key}`}>
          <input name="q" defaultValue={q} placeholder="Search…" aria-label="Search" />
          <button className="btn secondary" type="submit">
            <Icon name="search" />
            Search
          </button>
        </Form>
        <Link className="btn" href={`/${r.key}/new`}>
          <Icon name="plus" />
          New {r.singular.toLowerCase()}
        </Link>
      </PageHead>
      <Flash params={sp} />
      <div className="card table-wrap">
        <table>
          <thead>
            <tr>
              {cols.map((c) => (
                <th key={c.label} className={numeric(c.type) ? "num" : ""}>
                  {c.label}
                </th>
              ))}
              <th />
            </tr>
          </thead>
          <tbody>
            {rows.length === 0 && (
              <tr>
                <td colSpan={cols.length + 1} className="empty-cell">
                  No records{q ? ` match “${q}”` : ""}.
                </td>
              </tr>
            )}
            {rows.map((row) => (
              <tr key={row.id}>
                {row.cells.map((cell, i) => {
                  const c = cols[i];
                  return (
                    <td key={i} className={c && numeric(c.type) ? "num" : ""}>
                      {i === 0 ? (
                        <Link href={`/${r.key}/${encodeURIComponent(row.id)}`}>{cell}</Link>
                      ) : c?.type === "checkbox" && cell ? (
                        <span className={`badge ${cell === "Yes" ? "tone-green" : "void"}`}>{cell}</span>
                      ) : (
                        cell
                      )}
                    </td>
                  );
                })}
                <td className="actions">
                  <Link href={`/${r.key}/${encodeURIComponent(row.id)}`}>
                    <Icon name="edit" className="ico-sm" />
                    Edit
                  </Link>
                  {row.links.map((l) => (
                    <Link key={l.href} href={l.href}>
                      {l.label}
                    </Link>
                  ))}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <p className="muted small table-count">
        {rows.length} record{rows.length === 1 ? "" : "s"}
      </p>
    </>
  );
}
