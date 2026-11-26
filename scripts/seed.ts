import "./load-env";
import { seed } from "../src/db/seed";
import { getSql } from "../src/db";

const reset = process.argv.includes("--reset");
seed({ reset })
  .then(async (r) => {
    console.log(r.created ? "\n✓ seed complete" : "\n✓ nothing to do");
    await getSql().end();
    process.exit(0);
  })
  .catch(async (err) => {
    console.error("✗ seed failed:", err);
    await getSql().end().catch(() => {});
    process.exit(1);
  });
