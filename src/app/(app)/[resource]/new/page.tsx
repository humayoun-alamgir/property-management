import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { MasterForm } from "@/components/MasterForm";
import { Icon, PageHead } from "@/components/ui";
import { requirePerm } from "@/server/auth";
import { findResource, formModel } from "@/server/masters";
import { saveRecordAction } from "../actions";

type Props = { params: Promise<{ resource: string }> };

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const r = findResource((await params).resource);
  return { title: r ? `New ${r.singular}` : "Not found" };
}

export default async function NewRecordPage({ params }: Props) {
  const r = findResource((await params).resource);
  if (!r) notFound();
  await requirePerm(r.perm);
  const { fields, input } = formModel(r, null);
  return (
    <>
      <PageHead section={`/${r.key}`} title={`New ${r.singular}`}>
        <Link className="btn secondary" href={`/${r.key}`}>
          <Icon name="back" />
          {r.title}
        </Link>
      </PageHead>
      <MasterForm action={saveRecordAction.bind(null, r.key, null)} fields={fields} input={input} backHref={`/${r.key}`} />
    </>
  );
}
