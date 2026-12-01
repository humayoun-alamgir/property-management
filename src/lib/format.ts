/** Money is stored as integer poisha. These helpers convert to/from user input and display. */

const moneyFmt = new Intl.NumberFormat("en-IN", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const numFmt = new Intl.NumberFormat("en-IN", { maximumFractionDigits: 2 });

/** "1,23,456.50" → 12345650. Returns null for blank / invalid input. */
export function parseMoney(input: unknown): number | null {
  if (typeof input === "number") return Number.isFinite(input) ? Math.round(input * 100) : null;
  if (typeof input !== "string") return null;
  const cleaned = input.replace(/[,\s৳]/g, "");
  if (cleaned === "") return null;
  if (!/^-?\d+(\.\d{0,4})?$/.test(cleaned)) return null;
  return Math.round(Number(cleaned) * 100);
}

/** 12345650 → "1,23,456.50" */
export function money(poisha: number | null | undefined): string {
  return moneyFmt.format((poisha ?? 0) / 100);
}

/** Money for <input> values: 12345650 → "123456.50", 0 → "" when blankZero. */
export function moneyInput(poisha: number | null | undefined, blankZero = false): string {
  const v = poisha ?? 0;
  if (blankZero && v === 0) return "";
  return (v / 100).toFixed(2).replace(/\.00$/, "");
}

export function num(n: number | null | undefined): string {
  return numFmt.format(n ?? 0);
}

/** Fraction → percentage text: 0.1 → "10" */
export function pct(fraction: number | null | undefined): string {
  return numFmt.format((fraction ?? 0) * 100);
}

// ---------------------------------------------------------------- months / dates

const MONTHS = [
  "January", "February", "March", "April", "May", "June",
  "July", "August", "September", "October", "November", "December",
] as const;

export function isMonth(s: unknown): s is string {
  return typeof s === "string" && /^\d{4}-(0[1-9]|1[0-2])$/.test(s);
}

export function isIsoDate(s: unknown): s is string {
  if (typeof s !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(s)) return false;
  const d = new Date(`${s}T00:00:00Z`);
  return !Number.isNaN(d.getTime()) && d.toISOString().slice(0, 10) === s;
}

/** "2026-01" → "January 2026" */
export function monthLabel(ym: string | null | undefined): string {
  if (!ym || !isMonth(ym)) return ym ?? "";
  const [y, m] = ym.split("-");
  return `${MONTHS[Number(m) - 1]} ${y}`;
}

/** "January 2026" → "2026-01" (used by the Access importer). */
export function parseMonthLabel(label: string | null | undefined): string | null {
  if (!label) return null;
  const match = /^\s*([A-Za-z]+)\s+(\d{4})\s*$/.exec(label);
  if (!match) return null;
  const idx = MONTHS.findIndex((m) => m.toLowerCase() === match[1]!.toLowerCase());
  if (idx < 0) return null;
  return `${match[2]}-${String(idx + 1).padStart(2, "0")}`;
}

export function todayIso(): string {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
}

export function currentMonth(): string {
  return todayIso().slice(0, 7);
}

export function addMonths(ym: string, delta: number): string {
  const [y, m] = ym.split("-").map(Number) as [number, number];
  const total = y * 12 + (m - 1) + delta;
  return `${Math.floor(total / 12)}-${String((total % 12) + 1).padStart(2, "0")}`;
}

/** Whole months between two YYYY-MM values (b - a). */
export function monthDiff(a: string, b: string): number {
  const [ay, am] = a.split("-").map(Number) as [number, number];
  const [by, bm] = b.split("-").map(Number) as [number, number];
  return (by - ay) * 12 + (bm - am);
}

/** "2026-01-31" → "31 Jan 2026" */
export function dateLabel(iso: string | null | undefined): string {
  if (!iso || !isIsoDate(iso)) return iso ?? "";
  const [y, m, d] = iso.split("-");
  return `${d} ${MONTHS[Number(m) - 1]!.slice(0, 3)} ${y}`;
}

export function daysBetween(fromIso: string, toIso: string): number {
  const a = Date.parse(`${fromIso}T00:00:00Z`);
  const b = Date.parse(`${toIso}T00:00:00Z`);
  return Math.round((b - a) / 86_400_000);
}

/** Human description of a period in days, e.g. "1 year 2 months 5 days". */
export function describeDays(days: number): string {
  const abs = Math.abs(days);
  const years = Math.floor(abs / 365);
  const months = Math.floor((abs % 365) / 30);
  const rest = (abs % 365) % 30;
  const parts: string[] = [];
  if (years) parts.push(`${years} year${years > 1 ? "s" : ""}`);
  if (months) parts.push(`${months} month${months > 1 ? "s" : ""}`);
  if (rest || parts.length === 0) parts.push(`${rest} day${rest === 1 ? "" : "s"}`);
  return parts.join(" ");
}

// ---------------------------------------------------------------- amount in words (BDT)

const ONES = [
  "", "One", "Two", "Three", "Four", "Five", "Six", "Seven", "Eight", "Nine", "Ten",
  "Eleven", "Twelve", "Thirteen", "Fourteen", "Fifteen", "Sixteen", "Seventeen", "Eighteen", "Nineteen",
];
const TENS = ["", "", "Twenty", "Thirty", "Forty", "Fifty", "Sixty", "Seventy", "Eighty", "Ninety"];

function belowHundred(n: number): string {
  if (n < 20) return ONES[n]!;
  const t = TENS[Math.floor(n / 10)]!;
  return n % 10 ? `${t} ${ONES[n % 10]}` : t;
}

function belowThousand(n: number): string {
  const h = Math.floor(n / 100);
  const r = n % 100;
  return [h ? `${ONES[h]} Hundred` : "", r ? belowHundred(r) : ""].filter(Boolean).join(" ");
}

/** Bangladeshi numbering (crore / lakh). Works for any non-negative integer. */
function integerToWords(n: number): string {
  if (n === 0) return "Zero";
  const parts: string[] = [];
  const crore = Math.floor(n / 10_000_000);
  let rest = n % 10_000_000;
  if (crore) parts.push(`${integerToWords(crore)} Crore`);
  const lakh = Math.floor(rest / 100_000);
  rest %= 100_000;
  if (lakh) parts.push(`${belowHundred(lakh)} Lakh`);
  const thousand = Math.floor(rest / 1000);
  rest %= 1000;
  if (thousand) parts.push(`${belowHundred(thousand)} Thousand`);
  if (rest) parts.push(belowThousand(rest));
  return parts.join(" ");
}

/** 2924050 poisha → "Taka Twenty Nine Thousand Two Hundred Forty and Fifty Poisha Only" */
export function amountInWords(poisha: number): string {
  const negative = poisha < 0;
  const abs = Math.abs(Math.round(poisha));
  const taka = Math.floor(abs / 100);
  const p = abs % 100;
  const words = `Taka ${integerToWords(taka)}${p ? ` and ${belowHundred(p)} Poisha` : ""} Only`;
  return negative ? `Minus ${words}` : words;
}
