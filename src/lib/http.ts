import type { Request } from "express";
import { parseMoney } from "./format.ts";

export type Body = Record<string, unknown>;

export function body(req: Request): Body {
  return (req.body ?? {}) as Body;
}

export function str(v: unknown): string {
  if (typeof v === "string") return v.trim();
  if (Array.isArray(v) && typeof v[0] === "string") return v[0].trim();
  return "";
}

export function arr(v: unknown): string[] {
  if (Array.isArray(v)) return v.map((x) => (typeof x === "string" ? x.trim() : ""));
  if (typeof v === "string") return [v.trim()];
  return [];
}

/** Money field: blank → 0, invalid → throws FormError. */
export function moneyField(v: unknown, label: string): number {
  const s = str(v);
  if (s === "") return 0;
  const m = parseMoney(s);
  if (m === null || m < 0) throw new FormError(`${label}: enter a valid amount.`);
  return m;
}

export function intField(v: unknown, label: string): number {
  const s = str(v);
  if (s === "") return 0;
  const n = Number(s);
  if (!Number.isInteger(n) || n < 0) throw new FormError(`${label}: enter a whole number.`);
  return n;
}

export function idParam(v: unknown): number | null {
  const n = Number(str(v));
  return Number.isInteger(n) && n > 0 ? n : null;
}

export function queryStr(req: Request, key: string): string {
  return str(req.query[key]);
}

export class FormError extends Error {}
