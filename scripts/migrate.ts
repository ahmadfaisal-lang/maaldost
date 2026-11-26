import "./load-env";
import { runMigrations } from "../src/db/migrate";

runMigrations()
  .then(() => {
    console.log("✓ migrations applied");
    process.exit(0);
  })
  .catch((err) => {
    console.error("✗ migration failed:", err);
    process.exit(1);
  });
