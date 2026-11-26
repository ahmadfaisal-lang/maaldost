/** Load ./.env for scripts run on the host (Node's built-in parser handles quotes and inline comments). */
import { existsSync } from "node:fs";
import path from "node:path";

const file = path.resolve(process.cwd(), ".env");
if (existsSync(file)) {
  try {
    process.loadEnvFile(file);
  } catch (err) {
    console.warn("Could not load .env:", (err as Error).message);
  }
}
