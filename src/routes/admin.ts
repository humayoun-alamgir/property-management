import { type Request, type RequestHandler, type Response, Router } from "express";
import multer from "multer";
import { randomBytes } from "node:crypto";
import { mkdirSync, rmSync } from "node:fs";
import { join } from "node:path";
import { DATA_DIR, getDb } from "../db.ts";
import {
  clearFailures, hashPassword, isLockedOut, isPermission, PERMISSION_KEYS, PERMISSIONS, recordFailure, requireAdmin, requireLogin, requirePerm, verifyLogin,
} from "../lib/auth.ts";
import { todayIso } from "../lib/format.ts";
import { arr, body, idParam, str } from "../lib/http.ts";
import { signOutEveryone } from "../lib/session.ts";
import { getSettings, SETTING_KEYS, type SettingKey } from "../services/documents.ts";
import { applyStaged, cleanupRestoreDir, discardStaged, getStaged, RESTORE_DIR, RestoreError, stageBackup } from "../services/restore.ts";

const MAX_BACKUP_BYTES = 512 * 1024 * 1024;

const upload = multer({
  storage: multer.diskStorage({
    destination: (_req, _file, cb) => {
      mkdirSync(RESTORE_DIR, { recursive: true });
      cb(null, RESTORE_DIR);
    },
    filename: (_req, _file, cb) => cb(null, `upload-${randomBytes(12).toString("hex")}.tmp`),
  }),
  limits: { fileSize: MAX_BACKUP_BYTES, files: 1, fields: 5 },
});

function renderRestore(res: Response, status: number, error?: string): void {
  res.status(status).render("settings/restore", { title: "Restore Backup", staged: null, error });
}

/** Accepts one file field named "backup"; upload errors become a friendly message on the restore page. */
const receiveBackup: RequestHandler = (req: Request, res: Response, next) => {
  upload.single("backup")(req, res, (err: unknown) => {
    if (!err) return next();
    if (err instanceof multer.MulterError) {
      const msg = err.code === "LIMIT_FILE_SIZE" ? "The file is too large (limit 512 MB)." : "The upload failed. Choose one backup file and try again.";
      return renderRestore(res, 422, msg);
    }
    next(err);
  });
};

function safeNext(v: unknown): string {
  const s = str(v);
  return s.startsWith("/") && !s.startsWith("//") ? s : "/";
}

export function adminRouter(): Router {
  const router = Router();

  // ------------------------------------------------------------ login / logout
  router.get("/login", (req, res) => {
    if (req.user) return res.redirect("/");
    res.render("login", { title: "Sign in", next: safeNext(req.query["next"]), error: undefined, username: "", layout: "bare" });
  });

  router.post("/login", (req, res) => {
    const b = body(req);
    const username = str(b["username"]);
    const password = typeof b["password"] === "string" ? b["password"] : "";
    const next = safeNext(b["next"]);
    const key = `${req.ip ?? ""}|${username.toLowerCase()}`;
    const fail = (error: string, status: number) =>
      res.status(status).render("login", { title: "Sign in", next, error, username, layout: "bare" });
    if (isLockedOut(key)) return fail("Too many failed attempts. Try again in 15 minutes.", 429);
    const user = username && password ? verifyLogin(username, password) : null;
    if (!user) {
      recordFailure(key);
      return fail("Wrong username or password.", 401);
    }
    clearFailures(key);
    if (req.session) req.session["userId"] = user.id;
    res.redirect(next);
  });

  router.post("/logout", (req, res) => {
    req.session = null;
    res.redirect("/login");
  });

  // ------------------------------------------------------------ change own password
  router.get("/account/password", requireLogin, (_req, res) => res.render("settings/password", { title: "Change Password", error: undefined, ok: false }));

  router.post("/account/password", requireLogin, (req, res) => {
    const b = body(req);
    const current = typeof b["current"] === "string" ? b["current"] : "";
    const next = typeof b["password"] === "string" ? b["password"] : "";
    const confirm = typeof b["confirm"] === "string" ? b["confirm"] : "";
    const render = (error: string | undefined, ok = false, status = 200) => res.status(status).render("settings/password", { title: "Change Password", error, ok });
    if (!verifyLogin(req.user!.username, current)) return render("Current password is wrong.", false, 422);
    if (next.length < 6) return render("New password must be at least 6 characters.", false, 422);
    if (next !== confirm) return render("Passwords do not match.", false, 422);
    getDb().prepare("UPDATE users SET password_hash = ? WHERE id = ?").run(hashPassword(next), req.user!.id);
    render(undefined, true);
  });

  // ------------------------------------------------------------ business settings
  router.get("/settings", requirePerm("settings"), (req, res) => {
    res.render("settings/index", { title: "Business Profile", settings: getSettings(getDb()), keys: SETTING_KEYS, saved: req.query["saved"] === "1" });
  });

  router.post("/settings", requirePerm("settings"), (req, res) => {
    const b = body(req);
    const upsert = getDb().prepare("INSERT INTO settings (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value");
    getDb().transaction(() => {
      for (const k of Object.keys(SETTING_KEYS) as SettingKey[]) upsert.run(k, str(b[k]));
    })();
    res.redirect("/settings?saved=1");
  });

  // ------------------------------------------------------------ backup download
  router.get("/settings/backup", requirePerm("settings"), async (_req, res, next) => {
    const dir = join(DATA_DIR, "backups");
    mkdirSync(dir, { recursive: true });
    const file = join(dir, `property-backup-${todayIso()}-${Date.now()}.db`);
    try {
      await getDb().backup(file);
      res.download(file, `property-backup-${todayIso()}.db`, (err) => {
        rmSync(file, { force: true });
        if (err && !res.headersSent) next(err);
      });
    } catch (err) {
      rmSync(file, { force: true });
      next(err);
    }
  });

  // ------------------------------------------------------------ restore from backup (admins only)
  router.get("/settings/restore", requireAdmin, (_req, res) => {
    cleanupRestoreDir();
    renderRestore(res, 200);
  });

  router.post("/settings/restore", requireAdmin, receiveBackup, (req, res) => {
    if (!req.file) return renderRestore(res, 422, "Choose a backup file to upload.");
    try {
      const staged = stageBackup(req.file.path, req.file.originalname);
      res.render("settings/restore", { title: "Restore Backup", staged, error: undefined });
    } catch (err) {
      if (err instanceof RestoreError) return renderRestore(res, 422, err.message);
      throw err;
    }
  });

  router.post("/settings/restore/:token/cancel", requireAdmin, (req, res) => {
    discardStaged(str(req.params["token"]));
    res.redirect("/settings/restore");
  });

  router.post("/settings/restore/:token/confirm", requireAdmin, async (req, res) => {
    const token = str(req.params["token"]);
    const staged = getStaged(token);
    if (!staged) return renderRestore(res, 410, "This restore has expired or was already used. Upload the backup again.");
    if (body(req)["understand"] === undefined) {
      return res.status(422).render("settings/restore", { title: "Restore Backup", staged, error: "Tick the box to confirm you understand the current data will be replaced." });
    }
    try {
      const safetyName = await applyStaged(token);
      console.log(`Database restored from "${staged.originalName}" by ${req.user!.username}. Previous data saved as backups/${safetyName}`);
    } catch (err) {
      if (err instanceof RestoreError) return renderRestore(res, 409, err.message);
      throw err;
    }
    // User ids in the restored data may belong to different people: sign everyone out.
    signOutEveryone();
    req.session = null;
    res.redirect("/login?restored=1");
  });

  // ------------------------------------------------------------ users
  router.get("/users", requireAdmin, (_req, res) => {
    const users = getDb()
      .prepare<[], { id: number; username: string; is_admin: number; permissions: string; active: number }>("SELECT id, username, is_admin, permissions, active FROM users ORDER BY username")
      .all()
      .map((u) => ({ ...u, perms: (JSON.parse(u.permissions) as unknown[]).filter(isPermission) }));
    res.render("settings/users", { title: "Users", users, PERMISSIONS });
  });

  const userForm = (id: number | null) => {
    const u = id
      ? getDb().prepare<[number], { id: number; username: string; is_admin: number; permissions: string; active: number }>("SELECT * FROM users WHERE id = ?").get(id)
      : undefined;
    return u ? { ...u, perms: (JSON.parse(u.permissions) as unknown[]).filter(isPermission) } : undefined;
  };

  router.get("/users/new", requireAdmin, (_req, res) => res.render("settings/user-form", { title: "New User", u: null, PERMISSIONS, error: undefined }));
  router.get("/users/:id", requireAdmin, (req, res) => {
    const u = userForm(idParam(req.params["id"]));
    if (!u) return res.status(404).render("error", { title: "Not found", message: "User not found." });
    res.render("settings/user-form", { title: `Edit ${u.username}`, u, PERMISSIONS, error: undefined });
  });

  router.post(["/users/new", "/users/:id"], requireAdmin, (req, res) => {
    const id = req.params["id"] ? idParam(req.params["id"]) : null;
    const existing = id ? userForm(id) : undefined;
    if (id && !existing) return res.status(404).render("error", { title: "Not found", message: "User not found." });
    const b = body(req);
    const username = str(b["username"]);
    const password = typeof b["password"] === "string" ? b["password"] : "";
    const perms = arr(b["permissions"]).filter(isPermission);
    const isAdmin = b["is_admin"] !== undefined ? 1 : 0;
    const active = b["active"] !== undefined ? 1 : 0;
    const fail = (error: string) =>
      res.status(422).render("settings/user-form", {
        title: existing ? `Edit ${existing.username}` : "New User",
        u: { id: id ?? 0, username, is_admin: isAdmin, active, perms },
        PERMISSIONS,
        error,
      });
    if (!/^[A-Za-z0-9._-]{2,40}$/.test(username)) return fail("Username: 2–40 letters, digits, dot, dash or underscore.");
    if (!existing && password.length < 6) return fail("Password must be at least 6 characters.");
    if (existing && password && password.length < 6) return fail("Password must be at least 6 characters.");
    if (existing && existing.id === req.user!.id && (!isAdmin || !active)) return fail("You cannot remove your own admin access or deactivate yourself.");
    try {
      const db = getDb();
      if (existing) {
        db.prepare("UPDATE users SET username = ?, is_admin = ?, permissions = ?, active = ? WHERE id = ?").run(username, isAdmin, JSON.stringify(perms), active, existing.id);
        if (password) db.prepare("UPDATE users SET password_hash = ? WHERE id = ?").run(hashPassword(password), existing.id);
      } else {
        db.prepare("INSERT INTO users (username, password_hash, is_admin, permissions, active) VALUES (?, ?, ?, ?, ?)").run(username, hashPassword(password), isAdmin, JSON.stringify(perms), active);
      }
    } catch (err) {
      if (err instanceof Error && err.message.includes("UNIQUE")) return fail("That username is taken.");
      throw err;
    }
    res.redirect("/users");
  });

  return router;
}

export { PERMISSION_KEYS };
