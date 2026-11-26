/** Runs once when the Next.js server starts. In Docker (AUTO_MIGRATE=true) it applies DB migrations. */
export async function register() {
  if (process.env.NEXT_RUNTIME !== "nodejs") return;
  if (process.env.AUTO_MIGRATE !== "true") return;
  const path = await import("node:path");
  const { runMigrations } = await import("./src/db/migrate");
  try {
    await runMigrations(process.env.DATABASE_URL!, path.join(process.cwd(), "migrations"));
    console.log("[maaldost] database migrations applied");
  } catch (err) {
    console.error("[maaldost] migration failed (app keeps running):", err);
  }
}
