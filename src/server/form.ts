import { parseMoney } from "@/lib/format";

/** Thrown for user-correctable input problems; its message is shown on the form. */
export class FormError extends Error {}

/** Trimmed string value of a form field ("" when missing or a file). */
export function str(fd: FormData, key: string): string {
  const v = fd.get(key);
  return typeof v === "string" ? v.trim() : "";
}

/** All values of a repeated field, in order. */
export function all(fd: FormData, key: string): string[] {
  return fd.getAll(key).map((v) => (typeof v === "string" ? v.trim() : ""));
}

export const has = (fd: FormData, key: string): boolean => fd.has(key);

/** Money: blank → 0, invalid or negative → FormError. Returns poisha. */
export function moneyValue(raw: string | undefined, label: string): number {
  const s = (raw ?? "").trim();
  if (s === "") return 0;
  const m = parseMoney(s);
  if (m === null || m < 0) throw new FormError(`${label}: enter a valid amount.`);
  return m;
}

export function intValue(raw: string | undefined, label: string): number {
  const s = (raw ?? "").trim();
  if (s === "") return 0;
  const n = Number(s);
  if (!Number.isInteger(n) || n < 0) throw new FormError(`${label}: enter a whole number.`);
  return n;
}

/** Positive integer id, or null. */
export function toId(v: string | null | undefined): number | null {
  const n = Number((v ?? "").trim());
  return Number.isInteger(n) && n > 0 ? n : null;
}

/** Next.js searchParams value → single trimmed string. */
export function param(v: string | string[] | undefined): string {
  const s = Array.isArray(v) ? v[0] : v;
  return typeof s === "string" ? s.trim() : "";
}

export type SearchParams = Promise<Record<string, string | string[] | undefined>>;

/** Result of a form Server Action: undefined on success (it redirects), or an error message. */
export type ActionState = { error: string } | null;
