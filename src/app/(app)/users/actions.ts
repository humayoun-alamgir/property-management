"use server";

import { redirect } from "next/navigation";
import { hashPassword, isPermission, requireAdmin, requireUser, verifyLogin } from "@/server/auth";
import { getDb } from "@/server/db";
import { type ActionState, all, str } from "@/server/form";
import { findUser } from "@/server/users";

const rawPassword = (fd: FormData, key: string): string => {
  const v = fd.get(key);
  return typeof v === "string" ? v : "";
};

export async function saveUserAction(id: number | null, _prev: ActionState, fd: FormData): Promise<ActionState> {
  const me = await requireAdmin();
  const existing = id === null ? undefined : findUser(id);
  if (id !== null && !existing) return { error: "User not found." };
  const username = str(fd, "username");
  const password = rawPassword(fd, "password");
  const perms = all(fd, "permissions").filter(isPermission);
  const isAdmin = fd.has("is_admin") ? 1 : 0;
  const active = fd.has("active") ? 1 : 0;
  if (!/^[A-Za-z0-9._-]{2,40}$/.test(username)) return { error: "Username: 2–40 letters, digits, dot, dash or underscore." };
  if (!existing && password.length < 6) return { error: "Password must be at least 6 characters." };
  if (existing && password && password.length < 6) return { error: "Password must be at least 6 characters." };
  if (existing && existing.id === me.id && (!isAdmin || !active)) return { error: "You cannot remove your own admin access or deactivate yourself." };
  const db = getDb();
  try {
    if (existing) {
      db.transaction(() => {
        db.prepare("UPDATE users SET username = ?, is_admin = ?, permissions = ?, active = ? WHERE id = ?").run(username, isAdmin, JSON.stringify(perms), active, existing.id);
        if (password) db.prepare("UPDATE users SET password_hash = ? WHERE id = ?").run(hashPassword(password), existing.id);
      })();
    } else {
      db.prepare("INSERT INTO users (username, password_hash, is_admin, permissions, active) VALUES (?, ?, ?, ?, ?)").run(username, hashPassword(password), isAdmin, JSON.stringify(perms), active);
    }
  } catch (err) {
    if (err instanceof Error && err.message.includes("UNIQUE")) return { error: "That username is taken." };
    throw err;
  }
  redirect("/users?saved=1");
}

export async function changePasswordAction(_prev: ActionState, fd: FormData): Promise<ActionState> {
  const me = await requireUser();
  const next = rawPassword(fd, "password");
  if (!verifyLogin(me.username, rawPassword(fd, "current"))) return { error: "Current password is wrong." };
  if (next.length < 6) return { error: "New password must be at least 6 characters." };
  if (next !== rawPassword(fd, "confirm")) return { error: "Passwords do not match." };
  getDb().prepare("UPDATE users SET password_hash = ? WHERE id = ?").run(hashPassword(next), me.id);
  redirect("/account/password?saved=1");
}
