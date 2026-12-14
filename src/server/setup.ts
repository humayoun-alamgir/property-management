import { randomBytes } from "node:crypto";
import { hashPassword } from "@/server/auth";
import { DB_PATH, getDb } from "@/server/db";

/** First run: create an admin account so someone can sign in. Also opens and migrates the database. */
export function ensureFirstAdmin(): void {
  const db = getDb();
  console.log(`Property Management database: ${DB_PATH}`);
  const count = db.prepare<[], { n: number }>("SELECT COUNT(*) AS n FROM users").get()?.n ?? 0;
  if (count > 0) return;
  const password = process.env.ADMIN_PASSWORD ?? randomBytes(6).toString("base64url");
  db.prepare("INSERT INTO users (username, password_hash, is_admin, permissions) VALUES ('admin', ?, 1, '[]')").run(hashPassword(password));
  console.log(`\n  Created first user  →  username: admin   password: ${password}\n  Change it after signing in (top-right menu → Change password).\n`);
}
