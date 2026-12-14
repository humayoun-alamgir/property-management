import bcrypt from "bcryptjs";
import { headers } from "next/headers";
import { redirect } from "next/navigation";
import { cache } from "react";
import { getDb } from "@/server/db";
import { sessionUserId } from "@/server/session";

export const PERMISSIONS = {
  bill_entry: "Bill entry",
  bill_edit: "Void / edit bills & vouchers",
  collection: "Collection entry",
  journal: "Other (journal) entry",
  tenants: "Tenant & property profiles",
  masters: "Owners, locations, accounts, rates",
  employees: "Employee profiles",
  reports: "Reports",
  settings: "Business profile & backup",
  users: "User management",
} as const;

export type Permission = keyof typeof PERMISSIONS;
export const PERMISSION_KEYS = Object.keys(PERMISSIONS) as Permission[];

export function isPermission(p: unknown): p is Permission {
  return typeof p === "string" && p in PERMISSIONS;
}

export interface SessionUser {
  id: number;
  username: string;
  isAdmin: boolean;
  permissions: Permission[];
}

interface UserRow {
  id: number;
  username: string;
  password_hash: string;
  is_admin: number;
  permissions: string;
  active: number;
}

function parsePermissions(json: string): Permission[] {
  try {
    const parsed: unknown = JSON.parse(json);
    return Array.isArray(parsed) ? parsed.filter(isPermission) : [];
  } catch {
    return [];
  }
}

export function hashPassword(plain: string): string {
  return bcrypt.hashSync(plain, 10);
}

/** Loads the user fresh from the DB on every request so permission changes apply immediately. */
export function loadUser(id: number): SessionUser | null {
  const row = getDb()
    .prepare<[number], UserRow>("SELECT * FROM users WHERE id = ? AND active = 1")
    .get(id);
  if (!row) return null;
  return {
    id: row.id,
    username: row.username,
    isAdmin: row.is_admin === 1,
    permissions: parsePermissions(row.permissions),
  };
}

export function verifyLogin(username: string, password: string): SessionUser | null {
  const row = getDb()
    .prepare<[string], UserRow>("SELECT * FROM users WHERE username = ? AND active = 1")
    .get(username);
  // Always run a compare so timing doesn't reveal whether the username exists.
  const hash = row?.password_hash ?? "$2a$10$invalidinvalidinvalidinvalidinvalidinvalidinvalidinv";
  const ok = bcrypt.compareSync(password, hash);
  return ok && row ? loadUser(row.id) : null;
}

export function can(user: SessionUser | null | undefined, perm: Permission): boolean {
  return !!user && (user.isAdmin || user.permissions.includes(perm));
}

// ---------------------------------------------------------------- login throttling

const failures = new Map<string, { count: number; until: number }>();
const MAX_FAILURES = 5;
const LOCK_MS = 15 * 60 * 1000;

export function isLockedOut(key: string): boolean {
  const f = failures.get(key);
  if (!f) return false;
  if (Date.now() > f.until) {
    failures.delete(key);
    return false;
  }
  return f.count >= MAX_FAILURES;
}

export function recordFailure(key: string): void {
  const f = failures.get(key);
  const now = Date.now();
  if (!f || now > f.until) failures.set(key, { count: 1, until: now + LOCK_MS });
  else f.count += 1;
}

export function clearFailures(key: string): void {
  failures.delete(key);
}

// ---------------------------------------------------------------- request guards

/** The signed-in user for this request (re-read from the DB so permission changes apply at once). */
export const currentUser = cache(async (): Promise<SessionUser | null> => {
  const id = await sessionUserId();
  return id === null ? null : loadUser(id);
});

/** Path + query of the current request, set by src/proxy.ts; used to come back after signing in. */
async function currentUrl(): Promise<string> {
  const url = (await headers()).get("x-url") ?? "/";
  return url.startsWith("/") && !url.startsWith("//") ? url : "/";
}

export async function requireUser(): Promise<SessionUser> {
  const user = await currentUser();
  if (!user) redirect(`/login?next=${encodeURIComponent(await currentUrl())}`);
  return user;
}

export async function requirePerm(perm: Permission): Promise<SessionUser> {
  const user = await requireUser();
  if (!can(user, perm)) redirect(`/denied?need=${perm}`);
  return user;
}

export async function requireAdmin(): Promise<SessionUser> {
  const user = await requireUser();
  if (!user.isAdmin) redirect("/denied?need=admin");
  return user;
}

/** Client IP for login throttling. The app is meant to sit behind a reverse proxy (Caddy) that sets this header. */
export async function clientIp(): Promise<string> {
  const h = await headers();
  return h.get("x-forwarded-for")?.split(",")[0]?.trim() ?? h.get("x-real-ip") ?? "";
}
