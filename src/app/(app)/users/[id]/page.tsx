import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { UserForm } from "@/components/UserForm";
import { Icon, PageHead } from "@/components/ui";
import { requireAdmin } from "@/server/auth";
import { toId } from "@/server/form";
import { findUser } from "@/server/users";
import { saveUserAction } from "../actions";

type Props = { params: Promise<{ id: string }> };

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const id = toId((await params).id);
  const u = id ? findUser(id) : undefined;
  return { title: u ? `Edit ${u.username}` : "Not found" };
}

export default async function EditUserPage({ params }: Props) {
  await requireAdmin();
  const id = toId((await params).id);
  const user = id ? findUser(id) : undefined;
  if (!user) notFound();
  return (
    <>
      <PageHead section="/users" title={`Edit ${user.username}`}>
        <Link className="btn secondary" href="/users">
          <Icon name="back" />
          Users
        </Link>
      </PageHead>
      <UserForm action={saveUserAction.bind(null, user.id)} user={user} />
    </>
  );
}
