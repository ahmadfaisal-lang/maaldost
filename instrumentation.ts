/** Runs once when the Next.js server starts. In Docker (AUTO_MIGRATE=true) it applies DB migrations. */
export async function register() {
  if (process.env.NEXT_RUNTIME === "nodejs" && process.env.AUTO_MIGRATE === "true") {
    await import("./instrumentation-node");
  }
}
