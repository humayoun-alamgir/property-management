import { createReadStream, mkdirSync, rmSync, statSync } from "node:fs";
import { join } from "node:path";
import { Readable } from "node:stream";
import { can, currentUser } from "@/server/auth";
import { DATA_DIR, getDb } from "@/server/db";
import { todayIso } from "@/lib/format";

/** Streams a consistent snapshot of the live database as a download. */
export async function GET(request: Request): Promise<Response> {
  const user = await currentUser();
  if (!user) return Response.redirect(new URL("/login?next=%2Fsettings", request.url), 303);
  if (!can(user, "settings")) return new Response("You need the “Business profile & backup” permission.", { status: 403 });

  const dir = join(DATA_DIR, "backups");
  mkdirSync(dir, { recursive: true });
  const file = join(dir, `download-${Date.now()}-${process.pid}.db`);
  try {
    await getDb().backup(file);
  } catch (err) {
    rmSync(file, { force: true });
    throw err;
  }
  const stream = createReadStream(file);
  stream.on("close", () => rmSync(file, { force: true }));
  return new Response(Readable.toWeb(stream) as ReadableStream<Uint8Array>, {
    headers: {
      "Content-Type": "application/vnd.sqlite3",
      "Content-Length": String(statSync(file).size),
      "Content-Disposition": `attachment; filename="property-backup-${todayIso()}.db"`,
      "Cache-Control": "no-store",
    },
  });
}
