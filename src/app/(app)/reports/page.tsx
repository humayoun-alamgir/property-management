import type { Metadata } from "next";
import Link from "next/link";
import { CardHead, Icon, PageHead } from "@/components/ui";
import type { IconName, Tone } from "@/lib/icons";
import { requirePerm } from "@/server/auth";
import { reportList } from "@/server/reports";

export const metadata: Metadata = { title: "Reports" };

const GROUP_STYLE: Record<string, { icon: IconName; tone: Tone }> = {
  Tenants: { icon: "users", tone: "amber" },
  Properties: { icon: "building", tone: "blue" },
  Accounts: { icon: "chart", tone: "green" },
};

export default async function ReportsPage() {
  await requirePerm("reports");
  const groups = new Map<string, ReturnType<typeof reportList>>();
  for (const r of reportList()) groups.set(r.group, [...(groups.get(r.group) ?? []), r]);
  return (
    <>
      <PageHead section="/reports" title="Reports" />
      <div className="grid">
        {[...groups.entries()].map(([group, reports]) => {
          const style = GROUP_STYLE[group] ?? { icon: "chart", tone: "navy" };
          return (
            <div key={group} className="card report-list">
              <CardHead icon={style.icon} tone={style.tone}>{group}</CardHead>
              {reports.map((r) => (
                <Link key={r.key} href={`/reports/${r.key}`}>
                  <span className="grow">
                    <strong>{r.title}</strong>
                    <br />
                    <span className="small muted">{r.description}</span>
                  </span>
                  <Icon name="arrow" className="ico-sm" />
                </Link>
              ))}
            </div>
          );
        })}
      </div>
    </>
  );
}
