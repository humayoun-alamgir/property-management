"use server";

import { redirect } from "next/navigation";
import { requireAdmin, requirePerm } from "@/server/auth";
import { getDb } from "@/server/db";
import { type ActionState, str } from "@/server/form";
import { SETTING_KEYS, type SettingKey } from "@/server/services/documents";
import { applyStaged, discardStaged, getStaged, RestoreError } from "@/server/services/restore";
import { endSession, signOutEveryone } from "@/server/session";

export async function saveSettingsAction(_prev: ActionState, fd: FormData): Promise<ActionState> {
  await requirePerm("settings");
  const db = getDb();
  const upsert = db.prepare("INSERT INTO settings (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value");
  db.transaction(() => {
    for (const k of Object.keys(SETTING_KEYS) as SettingKey[]) upsert.run(k, str(fd, k));
  })();
  redirect("/settings?saved=1");
}

export async function confirmRestoreAction(token: string, _prev: ActionState, fd: FormData): Promise<ActionState> {
  const user = await requireAdmin();
  const staged = getStaged(token);
  if (!staged) return { error: "This restore has expired or was already used. Upload the backup again." };
  if (!fd.has("understand")) return { error: "Tick the box to confirm you understand the current data will be replaced." };
  try {
    const safetyName = await applyStaged(token);
    console.log(`Database restored from "${staged.originalName}" by ${user.username}. Previous data saved as backups/${safetyName}`);
  } catch (err) {
    if (err instanceof RestoreError) return { error: err.message };
    throw err;
  }
  // User ids in the restored data may belong to different people: sign everyone out.
  signOutEveryone();
  await endSession();
  redirect("/login?restored=1");
}

export async function cancelRestoreAction(token: string): Promise<ActionState> {
  await requireAdmin();
  discardStaged(token);
  redirect("/settings/restore");
}
