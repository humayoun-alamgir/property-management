import type { Metadata } from "next";
import Link from "next/link";
import type { ReactNode } from "react";
import { CardHead, Chip, Empty, Icon } from "@/components/ui";
import { daysBetween, dateLabel, money, monthLabel } from "@/lib/format";
import type { IconName, Tone } from "@/lib/icons";
import { can, requireUser } from "@/server/auth";
import { businessName } from "@/server/business";
import { dashboardData } from "@/server/dashboard";

export const metadata: Metadata = { title: "Dashboard" };

const TYPE_ICON: Record<string, IconName> = { BILL: "bill", COLLECTION: "cash", JOURNAL: "journal", OPENING: "flag" };
const TYPE_TONE: Record<string, Tone> = { BILL: "blue", COLLECTION: "green", JOURNAL: "amber", OPENING: "navy" };
const initial = (name: string) => name.trim().charAt(0).toUpperCase();

function Stat({ icon, tone, label, value, children }: { icon: IconName; tone: Tone; label: string; value: string; children?: ReactNode }) {
  return (
    <div className="stat">
      <Chip icon={icon} tone={tone} />
      <div className="stat-body">
        <div className="label">{label}</div>
        <div className="value">{value}</div>
        {children}
      </div>
    </div>
  );
}

export default async function DashboardPage() {
  const user = await requireUser();
  const { month, today, stats, expiring, topDues, recent } = dashboardData();
  const hour = new Date().getHours();
  const greeting = hour < 12 ? "Good morning" : hour < 17 ? "Good afternoon" : "Good evening";
  const coverage = stats.tenants ? Math.min(100, Math.round((stats.billsThisMonth / stats.tenants) * 100)) : 0;
  const has = (p: Parameters<typeof can>[1]) => can(user, p);

  return (
    <>
      <section className="hero">
        <div>
          <div className="hero-kicker">
            <Icon name="calendar" /> {dateLabel(today)} · Billing month {monthLabel(month)}
          </div>
          <h1>
            {greeting}, {user.username}
          </h1>
          <p>Here is how {businessName()} is doing today.</p>
        </div>
        <div className="hero-actions">
          {has("bill_entry") && (
            <Link className="action-tile" href="/bills/new">
              <Chip icon="bill" tone="blue" />
              <span>New bill</span>
            </Link>
          )}
          {has("collection") && (
            <Link className="action-tile" href="/collections/new">
              <Chip icon="cash" tone="green" />
              <span>Collection</span>
            </Link>
          )}
          {has("journal") && (
            <Link className="action-tile" href="/vouchers/new">
              <Chip icon="journal" tone="amber" />
              <span>Journal / expense</span>
            </Link>
          )}
        </div>
      </section>

      <div className="stats">
        <Stat icon="wallet" tone="navy" label="Total receivable" value={money(stats.receivable)}>
          <div className="small muted"><Link href="/reports/receivables">Aging report</Link></div>
        </Stat>
        <Stat icon="bill" tone="blue" label="Billed this month" value={money(stats.billedThisMonth)}>
          <div className="progress" title={`${coverage}% of tenants billed`}>
            <span style={{ width: `${coverage}%` }} />
          </div>
          <div className="small muted">
            {stats.billsThisMonth} of {stats.tenants} tenants billed · <Link href={`/reports/billing-status?month=${month}`}>check</Link>
          </div>
        </Stat>
        <Stat icon="cash" tone="green" label="Collected" value={money(stats.collectedThisMonth)}>
          <div className="small muted">This month · today {money(stats.collectedToday)}</div>
        </Stat>
        <Stat icon="bank" tone="cyan" label="Cash in hand" value={money(stats.cash)}>
          <div className="small muted">Bank: {money(stats.bank)}</div>
        </Stat>
        <Stat icon="users" tone="amber" label="Active tenants" value={String(stats.tenants)}>
          <div className="small muted">
            {stats.properties} properties · <Link href="/reports/vacant">{stats.vacant} vacant</Link>
          </div>
        </Stat>
      </div>

      <div className="grid">
        <div className="card">
          <CardHead icon="alert" tone="red">Highest dues</CardHead>
          {topDues.length === 0 ? (
            <Empty icon="check">No outstanding dues.</Empty>
          ) : (
            <ul className="list">
              {topDues.map((d) => (
                <li key={d.id}>
                  <span className="avatar">{initial(d.name)}</span>
                  <Link className="grow" href={`/reports/tenant-ledger?tenant=${d.id}`}>{d.name}</Link>
                  <strong className="num">{money(d.due)}</strong>
                  {has("collection") && (
                    <Link className="btn small secondary" href={`/collections/new?tenant=${d.id}`}>Collect</Link>
                  )}
                </li>
              ))}
            </ul>
          )}
          <Link className="card-foot" href="/reports/receivables">
            Full receivable report <Icon name="arrow" />
          </Link>
        </div>

        <div className="card">
          <CardHead icon="calendar" tone="amber">Deeds expiring in 60 days</CardHead>
          {expiring.length === 0 ? (
            <Empty icon="check">No deeds expiring soon.</Empty>
          ) : (
            <ul className="list">
              {expiring.map((t) => {
                const d = daysBetween(today, t.end_date);
                return (
                  <li key={t.id}>
                    <span className="avatar">{initial(t.name)}</span>
                    <span className="grow">
                      <Link href={`/tenants/${t.id}`}>{t.name}</Link>
                      <br />
                      <span className="small muted">{dateLabel(t.end_date)}</span>
                    </span>
                    <span className={`badge ${d < 0 ? "void" : d <= 15 ? "warn" : ""}`}>{d < 0 ? "Expired" : `${d} days`}</span>
                  </li>
                );
              })}
            </ul>
          )}
          <Link className="card-foot" href="/reports/deeds">
            Deed expiry report <Icon name="arrow" />
          </Link>
        </div>

        <div className="card">
          <CardHead icon="clock" tone="blue">Recent vouchers</CardHead>
          {recent.length === 0 ? (
            <Empty icon="receipt">No transactions yet.</Empty>
          ) : (
            <ul className="list">
              {recent.map((v) => (
                <li key={v.id}>
                  <Chip icon={TYPE_ICON[v.type] ?? "receipt"} tone={TYPE_TONE[v.type] ?? "navy"} size="sm" />
                  <span className="grow">
                    <Link href={`/vouchers/${v.id}`}>{v.voucher_no}</Link>
                    <br />
                    <span className="small muted">
                      {dateLabel(v.date)} · {v.narration}
                    </span>
                  </span>
                  <strong className="num">{money(v.amount)}</strong>
                </li>
              ))}
            </ul>
          )}
          {has("reports") && (
            <Link className="card-foot" href="/vouchers">
              All vouchers <Icon name="arrow" />
            </Link>
          )}
        </div>
      </div>

      <h2 className="section-title">Shortcuts</h2>
      <div className="shortcuts">
        {has("tenants") && (
          <>
            <Shortcut href="/tenants" icon="users" tone="amber">Tenants</Shortcut>
            <Shortcut href="/properties" icon="building" tone="blue">Properties</Shortcut>
          </>
        )}
        {has("masters") && (
          <>
            <Shortcut href="/owners" icon="key" tone="navy">Owners</Shortcut>
            <Shortcut href="/locations" icon="pin" tone="cyan">Locations &amp; rates</Shortcut>
          </>
        )}
        {has("bill_entry") && <Shortcut href="/bills" icon="printer" tone="blue">Print bills</Shortcut>}
        {has("collection") && <Shortcut href="/collections" icon="receipt" tone="green">Receipts</Shortcut>}
        {has("reports") && <Shortcut href="/reports" icon="chart" tone="navy">Reports</Shortcut>}
        {has("settings") && (
          <a className="shortcut" href="/settings/backup">
            <Chip icon="download" tone="red" />
            Backup
          </a>
        )}
      </div>
    </>
  );
}

function Shortcut({ href, icon, tone, children }: { href: string; icon: IconName; tone: Tone; children: ReactNode }) {
  return (
    <Link className="shortcut" href={href}>
      <Chip icon={icon} tone={tone} />
      {children}
    </Link>
  );
}
