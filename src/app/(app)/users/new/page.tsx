import type { Metadata } from "next";
import Link from "next/link";
import { UserForm } from "@/components/UserForm";
import { Icon, PageHead } from "@/components/ui";
import { requireAdmin } from "@/server/auth";
import { saveUserAction } from "../actions";

export const metadata: Metadata = { title: "New User" };

export default async function NewUserPage() {
  await requireAdmin();
  return (
    <>
      <PageHead section="/users" title="New User">
        <Link className="btn secondary" href="/users">
          <Icon name="back" />
          Users
        </Link>
      </PageHead>
      <UserForm action={saveUserAction.bind(null, null)} user={null} />
    </>
  );
}
