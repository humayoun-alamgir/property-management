import { createWriteStream, mkdirSync, rmSync } from "node:fs";
import { randomBytes } from "node:crypto";
import { join } from "node:path";
import { Readable, Transform } from "node:stream";
import { pipeline } from "node:stream/promises";
import { currentUser } from "@/server/auth";
import { cleanupRestoreDir, RESTORE_DIR, RestoreError, stageBackup } from "@/server/services/restore";

const MAX_BYTES = 512 * 1024 * 1024;

const json = (body: { token?: string; error?: string }, status: number) => Response.json(body, { status, headers: { "Cache-Control": "no-store" } });

/**
 * Receives a backup file as the raw request body (sent by the restore page) and stages it.
 * Streams to disk, so large backups never sit in memory. Admins only; same-origin only.
 */
export async function POST(request: Request): Promise<Response> {
  const user = await currentUser();
  if (!user?.isAdmin) return json({ error: "Administrator access required." }, 403);
  // Session cookies are SameSite=Strict; also refuse cross-site requests explicitly.
  const origin = request.headers.get("origin");
  if (!origin || new URL(origin).host !== new URL(request.url).host) return json({ error: "Cross-site request refused." }, 403);
  if (!request.body) return json({ error: "Choose a backup file to upload." }, 422);
  const declared = Number(request.headers.get("content-length") ?? "0");
  if (declared > MAX_BYTES) return json({ error: "The file is too large (limit 512 MB)." }, 413);

  cleanupRestoreDir();
  mkdirSync(RESTORE_DIR, { recursive: true });
  const upload = join(RESTORE_DIR, `upload-${randomBytes(12).toString("hex")}.tmp`);
  let received = 0;
  const limit = new Transform({
    transform(chunk: Buffer, _enc, cb) {
      received += chunk.length;
      cb(received > MAX_BYTES ? new RestoreError("The file is too large (limit 512 MB).") : null, chunk);
    },
  });
  try {
    await pipeline(Readable.fromWeb(request.body as import("node:stream/web").ReadableStream<Uint8Array>), limit, createWriteStream(upload));
    if (received === 0) throw new RestoreError("The file is empty.");
    const name = decodeURIComponent(request.headers.get("x-filename") ?? "backup.db");
    return json({ token: stageBackup(upload, name).token }, 200);
  } catch (err) {
    rmSync(upload, { force: true });
    if (err instanceof RestoreError) return json({ error: err.message }, 422);
    console.error("Restore upload failed:", err);
    return json({ error: "The upload failed. Try again." }, 500);
  }
}
