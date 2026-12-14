import Link from "next/link";
import type { ReactNode } from "react";
import { MenuCloser, NavLink } from "@/components/client";
import { Icon } from "@/components/ui";
import { can, requireUser } from "@/server/auth";
import { businessName } from "@/server/business";
import { logoutAction } from "./actions";

export default async function AppLayout({ children }: { children: ReactNode }) {
  const user = await requireUser();
  const business = businessName();
  const has = (p: Parameters<typeof can>[1]) => can(user, p);
  return (
    <>
      <header className="topbar">
        <Link className="brand" href="/" title={business}>
          {/* eslint-disable-next-line @next/next/no-img-element -- small static logo; no optimisation needed */}
          <img src="/logo.png" alt={business} />
        </Link>
        <nav>
          <NavLink href="/" icon="dashboard" exact>
            Dashboard
          </NavLink>
          {(has("bill_entry") || has("collection") || has("journal") || has("reports")) && (
          <details>
            <summary>
              <Icon name="edit" />
              Entry <Icon name="chevron" className="ico-sm" />
            </summary>
            <div className="menu">
              {has("bill_entry") && (
                <>
                  <Link href="/bills/new"><Icon name="bill" />New bill</Link>
                  <Link href="/bills"><Icon name="printer" />Bills by month</Link>
                </>
              )}
              {has("collection") && (
                <>
                  <Link href="/collections/new"><Icon name="cash" />New collection</Link>
                  <Link href="/collections"><Icon name="receipt" />Collections</Link>
                </>
              )}
              {has("journal") && (
                <>
                  <hr />
                  <Link href="/vouchers/new"><Icon name="journal" />Journal / expense entry</Link>
                </>
              )}
              {has("reports") && <Link href="/vouchers"><Icon name="clock" />All vouchers</Link>}
            </div>
          </details>
          )}
          {(has("tenants") || has("masters") || has("employees")) && (
          <details>
            <summary>
              <Icon name="users" />
              Profiles <Icon name="chevron" className="ico-sm" />
            </summary>
            <div className="menu">
              {has("tenants") && (
                <>
                  <Link href="/tenants"><Icon name="users" />Tenants</Link>
                  <Link href="/properties"><Icon name="building" />Properties</Link>
                </>
              )}
              {has("masters") && (
                <>
                  <Link href="/owners"><Icon name="key" />Property owners</Link>
                  <Link href="/locations"><Icon name="pin" />Locations &amp; rates</Link>
                </>
              )}
              {has("employees") && <Link href="/employees"><Icon name="user" />Employees</Link>}
            </div>
          </details>
          )}
          {has("reports") && (
            <NavLink href="/reports" icon="chart">
              Reports
            </NavLink>
          )}
          {(has("masters") || has("settings") || user.isAdmin) && (
          <details>
            <summary>
              <Icon name="settings" />
              Setup <Icon name="chevron" className="ico-sm" />
            </summary>
            <div className="menu">
              {has("masters") && (
                <>
                  <Link href="/accounts"><Icon name="journal" />Chart of accounts</Link>
                  <Link href="/gas-categories"><Icon name="flame" />Gas bill rates</Link>
                </>
              )}
              {has("settings") && (
                <>
                  <Link href="/settings"><Icon name="settings" />Business profile</Link>
                  {/* Plain link: a file download, not a page */}
                  <a href="/settings/backup"><Icon name="download" />Download backup</a>
                </>
              )}
              {user.isAdmin && (
                <>
                  <Link href="/settings/restore"><Icon name="save" />Restore backup</Link>
                  <Link href="/users"><Icon name="lock" />Users &amp; permissions</Link>
                </>
              )}
            </div>
          </details>
          )}
        </nav>
        <details className="user">
          <summary>
            <span className="avatar sm">{user.username.charAt(0).toUpperCase()}</span>
            {user.username} <Icon name="chevron" className="ico-sm" />
          </summary>
          <div className="menu">
            <Link href="/account/password"><Icon name="key" />Change password</Link>
            <hr />
            <form action={logoutAction}>
              <button type="submit"><Icon name="logout" />Sign out</button>
            </form>
          </div>
        </details>
        <MenuCloser />
      </header>
      <main>
        <div className="print-brand">
          {/* eslint-disable-next-line @next/next/no-img-element -- printed letterhead logo */}
          <img src="/logo.png" alt="" />
          <div><strong>{business}</strong></div>
        </div>
        {children}
      </main>
    </>
  );
}
