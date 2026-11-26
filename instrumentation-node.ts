import path from "node:path";
import { runMigrations } from "./src/db/migrate";

try {
  await runMigrations(process.env.DATABASE_URL!, path.join(process.cwd(), "migrations"));
  console.log("[maaldost] database migrations applied");
} catch (err) {
  console.error("[maaldost] migration failed (app keeps running):", err);
}
