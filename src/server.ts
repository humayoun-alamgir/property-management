import cookieSession from "cookie-session";
import express, { type NextFunction, type Request, type Response } from "express";
import { randomBytes } from "node:crypto";
import { existsSync, mkdirSync, readFileSync, statSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { DATA_DIR, DB_PATH, getDb, ROOT } from "./db.ts";
import { attachUser, hashPassword, requireLogin } from "./lib/auth.ts";
import * as fmt from "./lib/format.ts";
import { icon, pageChip } from "./lib/icons.ts";
import { adminRouter } from "./routes/admin.ts";
import { billsRouter } from "./routes/bills.ts";
import { collectionsRouter } from "./routes/collections.ts";
import { mastersRouter } from "./routes/masters.ts";
import { reportsRouter } from "./routes/reports.ts";
import { vouchersRouter } from "./routes/vouchers.ts";
import { getSettings } from "./services/documents.ts";

const PORT = Number(process.env.PORT ?? 9003);
const HOST = process.env.HOST ?? "0.0.0.0";

function sessionSecret(): string {
  if (process.env.SESSION_SECRET) return process.env.SESSION_SECRET;
  mkdirSync(DATA_DIR, { recursive: true });
  const file = join(DATA_DIR, ".secret");
  if (!existsSync(file)) writeFileSync(file, randomBytes(32).toString("hex"), { mode: 0o600 });
  return readFileSync(file, "utf8").trim();
}

/** First run: create an admin account so someone can sign in. */
function ensureAdmin(): void {
  const db = getDb();
  const count = db.prepare<[], { n: number }>("SELECT COUNT(*) AS n FROM users").get()?.n ?? 0;
  if (count > 0) return;
  const password = process.env.ADMIN_PASSWORD ?? randomBytes(6).toString("base64url");
  db.prepare("INSERT INTO users (username, password_hash, is_admin, permissions) VALUES ('admin', ?, 1, '[]')").run(hashPassword(password));
  console.log(`\n  Created first user  →  username: admin   password: ${password}\n  Change it after signing in (top-right menu → Change password).\n`);
}

/** Changes whenever a static asset changes, so browsers never use a stale cached copy. */
const assetVersion = (): string =>
  Math.max(...["app.css", "app.js", "logo.png"].map((f) => Math.floor(statSync(join(ROOT, "public", f)).mtimeMs))).toString(36);

const app = express();
app.set("view engine", "ejs");
app.set("views", join(ROOT, "views"));
app.set("trust proxy", "loopback");
app.disable("x-powered-by");

app.use((_req, res, next) => {
  res.setHeader("X-Content-Type-Options", "nosniff");
  res.setHeader("X-Frame-Options", "DENY");
  res.setHeader("Referrer-Policy", "same-origin");
  res.setHeader(
    "Content-Security-Policy",
    "default-src 'self'; style-src 'self' 'unsafe-inline'; script-src 'self'; img-src 'self' data:; form-action 'self'; frame-ancestors 'none'",
  );
  next();
});
app.use("/static", express.static(join(ROOT, "public"), { maxAge: "1h" }));
app.use(express.urlencoded({ extended: true, limit: "1mb", parameterLimit: 5000 }));
app.use(
  cookieSession({
    name: "pm_session",
    keys: [sessionSecret()],
    maxAge: 12 * 60 * 60 * 1000,
    httpOnly: true,
    sameSite: "strict", // blocks cross-site form posts (CSRF) for this internal app
    secure: process.env.COOKIE_SECURE === "1",
  }),
);
app.use(attachUser);
app.use((req, res, next) => {
  Object.assign(res.locals, fmt, {
    path: req.path,
    assetV: assetVersion(),
    icon,
    pageChip: pageChip(req.path),
    query: req.query,
    business: getSettings(getDb()).business_name || "Property Management",
  });
  next();
});

app.use(adminRouter());

app.get("/", requireLogin, (_req, res) => {
  const db = getDb();
  const month = fmt.currentMonth();
  const today = fmt.todayIso();
  const one = <T>(sql: string, ...params: unknown[]) => db.prepare<unknown[], T>(sql).get(...params);
  const stats = {
    tenants: one<{ n: number }>("SELECT COUNT(*) AS n FROM tenants WHERE active = 1")?.n ?? 0,
    properties: one<{ n: number }>("SELECT COUNT(*) AS n FROM properties WHERE active = 1")?.n ?? 0,
    vacant:
      one<{ n: number }>(
        "SELECT COUNT(*) AS n FROM properties p WHERE p.active = 1 AND NOT EXISTS (SELECT 1 FROM tenants t WHERE t.property_id = p.id AND t.active = 1)",
      )?.n ?? 0,
    receivable: one<{ b: number | null }>("SELECT SUM(dr - cr) AS b FROM v_entries WHERE account_code = 'AR'")?.b ?? 0,
    billedThisMonth:
      one<{ b: number | null }>("SELECT SUM(dr) AS b FROM v_entries WHERE account_code = 'AR' AND voucher_type = 'BILL' AND billing_month = ?", month)?.b ?? 0,
    billsThisMonth: one<{ n: number }>("SELECT COUNT(*) AS n FROM vouchers WHERE type = 'BILL' AND void = 0 AND billing_month = ?", month)?.n ?? 0,
    collectedThisMonth:
      one<{ b: number | null }>(
        "SELECT SUM(dr) AS b FROM v_entries WHERE voucher_type = 'COLLECTION' AND account_code IN ('CAS','BAN') AND substr(date, 1, 7) = ?",
        month,
      )?.b ?? 0,
    collectedToday:
      one<{ b: number | null }>("SELECT SUM(dr) AS b FROM v_entries WHERE voucher_type = 'COLLECTION' AND account_code IN ('CAS','BAN') AND date = ?", today)
        ?.b ?? 0,
    cash: one<{ b: number | null }>("SELECT SUM(dr - cr) AS b FROM v_entries WHERE account_code = 'CAS'")?.b ?? 0,
    bank: one<{ b: number | null }>("SELECT SUM(dr - cr) AS b FROM v_entries WHERE account_code = 'BAN'")?.b ?? 0,
  };
  const expiring = db
    .prepare<
      [string],
      { id: number; name: string; end_date: string }
    >("SELECT id, name, end_date FROM tenants WHERE active = 1 AND end_date IS NOT NULL AND end_date <= date(?, '+60 days') ORDER BY end_date LIMIT 10")
    .all(today);
  const topDues = db
    .prepare<[], { id: number; name: string; due: number }>(
      `SELECT t.id, t.name, SUM(e.dr - e.cr) AS due FROM v_entries e JOIN tenants t ON t.id = e.tenant_id
       WHERE e.account_code = 'AR' GROUP BY t.id HAVING due > 0 ORDER BY due DESC LIMIT 10`,
    )
    .all();
  const recent = db
    .prepare<[], { id: number; voucher_no: string; type: string; date: string; narration: string; amount: number }>(
      `SELECT v.id, v.voucher_no, v.type, v.date, v.narration, (SELECT SUM(dr) FROM entries e WHERE e.voucher_id = v.id) AS amount
       FROM vouchers v WHERE v.void = 0 ORDER BY v.id DESC LIMIT 8`,
    )
    .all();
  res.render("dashboard", { title: "Dashboard", stats, expiring, topDues, recent, month, today, hour: new Date().getHours() });
});

const protectedRoutes = express.Router();
protectedRoutes.use(requireLogin);
protectedRoutes.use(mastersRouter());
protectedRoutes.use(billsRouter());
protectedRoutes.use(collectionsRouter());
protectedRoutes.use(vouchersRouter());
protectedRoutes.use(reportsRouter());
app.use(protectedRoutes);

app.use((_req, res) => {
  res.status(404).render("error", { title: "Not found", message: "This page does not exist." });
});

app.use((err: unknown, _req: Request, res: Response, _next: NextFunction) => {
  console.error(err);
  if (res.headersSent) return;
  res.status(500).render("error", { title: "Something went wrong", message: "An unexpected error occurred. The details were written to the server log." });
});

ensureAdmin();
app.listen(PORT, HOST, () => {
  console.log(`Property Management running at http://localhost:${PORT}  (database: ${DB_PATH})`);
});
