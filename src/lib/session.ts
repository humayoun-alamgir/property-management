import cookieSession from "cookie-session";
import type { RequestHandler } from "express";
import { randomBytes } from "node:crypto";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { DATA_DIR } from "../db.ts";

const SECRET_FILE = join(DATA_DIR, ".secret");
const EPOCH_FILE = join(DATA_DIR, ".session-epoch");

function baseSecret(): string {
  if (process.env.SESSION_SECRET) return process.env.SESSION_SECRET;
  mkdirSync(DATA_DIR, { recursive: true });
  if (!existsSync(SECRET_FILE)) writeFileSync(SECRET_FILE, randomBytes(32).toString("hex"), { mode: 0o600 });
  return readFileSync(SECRET_FILE, "utf8").trim();
}

/** Bumped to sign every user out (e.g. after a database restore). Persisted so it survives restarts. */
function readEpoch(): string {
  return existsSync(EPOCH_FILE) ? readFileSync(EPOCH_FILE, "utf8").trim() : "0";
}

/** Epoch "0" (never rotated) keeps the plain secret so existing sign-ins stay valid. */
function epochKey(): string {
  const epoch = readEpoch();
  return epoch === "0" ? baseSecret() : `${baseSecret()}:${epoch}`;
}

function build(): RequestHandler {
  return cookieSession({
    name: "pm_session",
    keys: [epochKey()],
    maxAge: 12 * 60 * 60 * 1000,
    httpOnly: true,
    sameSite: "strict", // blocks cross-site form posts (CSRF) for this internal app
    secure: process.env.COOKIE_SECURE === "1",
  });
}

let current = build();

/** Session middleware; delegates so the signing key can be rotated without a restart. */
export const sessionMiddleware: RequestHandler = (req, res, next) => current(req, res, next);

/** Invalidates every existing session cookie, signing all users out. */
export function signOutEveryone(): void {
  mkdirSync(DATA_DIR, { recursive: true });
  writeFileSync(EPOCH_FILE, randomBytes(8).toString("hex"), { mode: 0o600 });
  current = build();
}
