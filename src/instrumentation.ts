/** Runs once when the server starts. */
export async function register(): Promise<void> {
  if (process.env.NEXT_RUNTIME === "nodejs") {
    const { ensureFirstAdmin } = await import("@/server/setup");
    ensureFirstAdmin();
  }
}
