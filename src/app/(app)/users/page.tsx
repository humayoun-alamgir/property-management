import type { Metadata } from "next";
import Link from "next/link";
import { Flash, Icon, PageHead } from "@/components/ui";
import { PERMISSIONS, requireAdmin } from "@/server/auth";
import { type SearchParams } from "@/server/form";
import { listUsers } from "@/server/users";

export const metadata: Metadata = { title: "Users" };

export default async function UsersPage({ searchParams }: { searchParams: SearchParams }) {
  await requireAdmin();
  const users = listUsers();
  return (
    <>
      <PageHead section="/users" title="Users & Permissions">
        <Link className="btn" href="/users/new">
          <Icon name="plus" />
          New user
        </Link>
      </PageHead>
      <Flash params={await searchParams} />
      <div className="card table-wrap">
        <table>
          <thead>
            <tr>
              <th>Username</th>
              <th>Role</th>
              <th>Permissions</th>
              <th>Status</th>
            </tr>
          </thead>
          <tbody>
            {users.map((u) => (
              <tr key={u.id}>
                <td>
                  <Link className="user-cell" href={`/users/${u.id}`}>
                    <span className="avatar sm">{u.username.charAt(0).toUpperCase()}</span>
                    {u.username}
                  </Link>
                </td>
                <td>
                  <span className={`badge ${u.is_admin ? "tone-navy" : "tone-blue"}`}>{u.is_admin ? "Administrator" : "User"}</span>
                </td>
                <td className="small">{u.is_admin ? "All" : u.perms.map((p) => PERMISSIONS[p]).join(", ")}</td>
                <td>
                  <span className={`badge ${u.active ? "tone-green" : "void"}`}>{u.active ? "Active" : "Disabled"}</span>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </>
  );
}
