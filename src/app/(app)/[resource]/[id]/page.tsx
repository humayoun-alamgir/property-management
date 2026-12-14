import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { ActionForm, SubmitButton } from "@/components/client";
import { MasterForm } from "@/components/MasterForm";
import { Icon, PageHead } from "@/components/ui";
import { requirePerm } from "@/server/auth";
import { findRecord, findResource, formModel } from "@/server/masters";
import { deleteRecordAction, saveRecordAction } from "../actions";

type Props = { params: Promise<{ resource: string; id: string }> };

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const r = findResource((await params).resource);
  return { title: r ? `Edit ${r.singular}` : "Not found" };
}

export default async function EditRecordPage({ params }: Props) {
  const p = await params;
  const r = findResource(p.resource);
  if (!r) notFound();
  await requirePerm(r.perm);
  const id = decodeURIComponent(p.id);
  const row = findRecord(r, id);
  if (!row) notFound();
  const { fields, input } = formModel(r, row);
  const singular = r.singular.toLowerCase();
  return (
    <>
      <PageHead section={`/${r.key}`} title={`Edit ${r.singular}`}>
        <Link className="btn secondary" href={`/${r.key}`}>
          <Icon name="back" />
          {r.title}
        </Link>
      </PageHead>
      <MasterForm action={saveRecordAction.bind(null, r.key, id)} fields={fields} input={input} backHref={`/${r.key}`} />
      <ActionForm action={deleteRecordAction.bind(null, r.key, id)} confirm={`Delete this ${singular}? This cannot be undone.`} className="no-print danger-zone">
        <SubmitButton className="btn danger small" icon="trash">
          Delete {singular}
        </SubmitButton>
        <span className="muted small">Records used by vouchers or other records cannot be deleted — mark them inactive instead.</span>
      </ActionForm>
    </>
  );
}
