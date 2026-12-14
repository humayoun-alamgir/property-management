import { getDb } from "@/server/db";
import { isPermission, type Permission } from "@/server/auth";

export interface UserRecord {
  id: number;
  username: string;
  is_admin: number;
  active: number;
  perms: Permission[];
}

function parsePerms(json: string): Permission[] {
  try {
    const v: unknown = JSON.parse(json);
    return Array.isArray(v) ? v.filter(isPermission) : [];
  } catch {
    return [];
  }
}

type Row = Omit<UserRecord, "perms"> & { permissions: string };

export function listUsers(): UserRecord[] {
  return getDb()
    .prepare<[], Row>("SELECT id, username, is_admin, permissions, active FROM users ORDER BY username")
    .all()
    .map(({ permissions, ...u }) => ({ ...u, perms: parsePerms(permissions) }));
}

export function findUser(id: number): UserRecord | undefined {
  const row = getDb().prepare<[number], Row>("SELECT id, username, is_admin, permissions, active FROM users WHERE id = ?").get(id);
  if (!row) return undefined;
  const { permissions, ...u } = row;
  return { ...u, perms: parsePerms(permissions) };
}
