import { createHmac, randomBytes, timingSafeEqual } from "node:crypto";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { cookies } from "next/headers";
import { DATA_DIR } from "@/server/db";

const COOKIE = "pm_session";
const MAX_AGE_S = 12 * 60 * 60;
const SECRET_FILE = join(DATA_DIR, ".secret");
const EPOCH_FILE = join(DATA_DIR, ".session-epoch");

function baseSecret(): string {
  if (process.env.SESSION_SECRET) return process.env.SESSION_SECRET;
  mkdirSync(DATA_DIR, { recursive: true });
  if (!existsSync(SECRET_FILE)) writeFileSync(SECRET_FILE, randomBytes(32).toString("hex"), { mode: 0o600 });
  return readFileSync(SECRET_FILE, "utf8").trim();
}

/** Bumped to sign every user out (e.g. after a database restore). Persisted so it survives restarts. */
function signingKey(): string {
  const epoch = existsSync(EPOCH_FILE) ? readFileSync(EPOCH_FILE, "utf8").trim() : "0";
  return `${baseSecret()}:${epoch}`;
}

interface Payload {
  uid: number;
  exp: number;
}

const sign = (data: string, key: string) => createHmac("sha256", key).update(data).digest("base64url");

function encode(p: Payload): string {
  const data = Buffer.from(JSON.stringify(p)).toString("base64url");
  return `${data}.${sign(data, signingKey())}`;
}

function decode(token: string | undefined): Payload | null {
  if (!token) return null;
  const [data, mac] = token.split(".");
  if (!data || !mac) return null;
  const expected = Buffer.from(sign(data, signingKey()));
  const given = Buffer.from(mac);
  if (expected.length !== given.length || !timingSafeEqual(expected, given)) return null;
  try {
    const p: unknown = JSON.parse(Buffer.from(data, "base64url").toString("utf8"));
    if (typeof p !== "object" || p === null) return null;
    const { uid, exp } = p as Record<string, unknown>;
    if (typeof uid !== "number" || typeof exp !== "number" || exp < Date.now() / 1000) return null;
    return { uid, exp };
  } catch {
    return null;
  }
}

/** User id from a valid session cookie, or null. */
export async function sessionUserId(): Promise<number | null> {
  return decode((await cookies()).get(COOKIE)?.value)?.uid ?? null;
}

/** Call only from a Server Action or Route Handler. */
export async function startSession(uid: number): Promise<void> {
  (await cookies()).set(COOKIE, encode({ uid, exp: Math.floor(Date.now() / 1000) + MAX_AGE_S }), {
    httpOnly: true,
    sameSite: "strict", // blocks cross-site form posts; Server Actions also check the Origin header
    secure: process.env.COOKIE_SECURE === "1",
    path: "/",
    maxAge: MAX_AGE_S,
  });
}

/** Call only from a Server Action or Route Handler. */
export async function endSession(): Promise<void> {
  (await cookies()).delete(COOKIE);
}

/** Invalidates every existing session cookie, signing all users out. */
export function signOutEveryone(): void {
  mkdirSync(DATA_DIR, { recursive: true });
  writeFileSync(EPOCH_FILE, randomBytes(8).toString("hex"), { mode: 0o600 });
}
