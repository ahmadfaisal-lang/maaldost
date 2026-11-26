// Load .env for DB-backed tests (INTERNAL_API_KEY stays the test value from vitest.config.mts).
import { existsSync } from "node:fs";

const key = process.env.INTERNAL_API_KEY;
if (existsSync(".env")) {
  try {
    process.loadEnvFile(".env");
  } catch {
    /* ignore */
  }
}
process.env.INTERNAL_API_KEY = key;
process.env.DRY_RUN = "true";
