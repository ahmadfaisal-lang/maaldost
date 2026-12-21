/** MongoDB has no migrations: this creates/syncs the collections' indexes (unique keys back the dedupe logic). */
import "./load-env";
import { connectDb, disconnectDb } from "../server/db/connect";

connectDb()
  .then(async () => {
    console.log("✓ MongoDB indexes in sync");
    await disconnectDb();
    process.exit(0);
  })
  .catch((err) => {
    console.error("✗ index sync failed:", err);
    process.exit(1);
  });
