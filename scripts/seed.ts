import "./load-env";
import { connectDb, disconnectDb } from "../server/db/connect";
import { seed } from "../server/db/seed";

const reset = process.argv.includes("--reset");
connectDb()
  .then(() => seed({ reset }))
  .then(async (r) => {
    console.log(r.created ? "\n✓ seed complete" : "\n✓ nothing to do");
    await disconnectDb();
    process.exit(0);
  })
  .catch(async (err) => {
    console.error("✗ seed failed:", err);
    await disconnectDb().catch(() => {});
    process.exit(1);
  });
