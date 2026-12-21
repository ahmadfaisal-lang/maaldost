/** Prints the top results for the Phase 2 acceptance queries: pnpm tsx scripts/search-check.ts ["query" ...] */
import "./load-env";
import { connectDb, disconnectDb } from "../server/db/connect";
import { getDefaultDealerId } from "../server/services/dealers";
import { hybridSearch } from "../server/services/search";

const queries = process.argv.slice(2).length
  ? process.argv.slice(2)
  : ["doodh barhane wali wanda", "bhains ke liye khal ka rate", "دودھ بڑھانے والا ونڈا", "katte ko mota karna hai", "wanda kaise rakhein", "jazzcash se payment", "bakri ki feed"];

(async () => {
  await connectDb();
  const dealerId = (await getDefaultDealerId())!;
  for (const q of queries) {
    const r = await hybridSearch(dealerId, q, { limit: 3, source: "api", log: false });
    console.log(`\n"${q}"  filters=${JSON.stringify(r.filters)}  model=${r.embeddingModel}`);
    for (const h of r.results) console.log(`  ${h.score.toFixed(4)}  [${h.type}] ${h.title}${h.product ? `  Rs ${h.product.pricePerBag}` : ""}`);
  }
  await disconnectDb();
})();
