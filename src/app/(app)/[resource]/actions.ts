"use server";

import { redirect } from "next/navigation";
import { requirePerm } from "@/server/auth";
import type { ActionState } from "@/server/form";
import { deleteRecord, findRecord, findResource, saveRecord } from "@/server/masters";

export type RecordState = { errors: Record<string, string> } | null;

export async function saveRecordAction(key: string, id: string | null, _prev: RecordState, fd: FormData): Promise<RecordState> {
  const r = findResource(key);
  if (!r) return { errors: { _form: "Unknown record type." } };
  await requirePerm(r.perm);
  if (id !== null && !findRecord(r, id)) return { errors: { _form: `${r.singular} not found.` } };
  const body: Record<string, string | undefined> = {};
  for (const f of r.fields) {
    const v = fd.get(f.name);
    body[f.name] = typeof v === "string" ? v : undefined;
  }
  const result = saveRecord(r, id, body);
  if (!result.ok) return { errors: result.errors };
  redirect(`/${r.key}?saved=1`);
}

export async function deleteRecordAction(key: string, id: string, _prev: ActionState): Promise<ActionState> {
  const r = findResource(key);
  if (!r) return { error: "Unknown record type." };
  await requirePerm(r.perm);
  if (!findRecord(r, id)) return { error: `${r.singular} not found.` };
  const error = deleteRecord(r, id);
  if (error) return { error };
  redirect(`/${r.key}?deleted=1`);
}
