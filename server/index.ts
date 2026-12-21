import { createApp } from "./app";
import { connectDb, disconnectDb } from "./db/connect";
import { config } from "./lib/config";

async function main() {
  if (!config.authSecret) console.warn("[maaldost] AUTH_SECRET is not set: sessions use an insecure fallback secret.");
  await connectDb();
  const app = createApp();
  const server = app.listen(config.port, () => console.log(`[maaldost] API + dashboard on http://localhost:${config.port}`));
  const stop = async () => {
    server.close();
    await disconnectDb();
    process.exit(0);
  };
  process.on("SIGTERM", stop);
  process.on("SIGINT", stop);
}

main().catch((err) => {
  console.error("[maaldost] failed to start:", err);
  process.exit(1);
});
