import { defineConfig } from "vitest/config";
import path from "node:path";

export default defineConfig({
  resolve: {
    alias: { "@": path.resolve(import.meta.dirname, "src") },
  },
  test: {
    include: ["tests/unit/**/*.test.ts", "tests/api/**/*.test.ts"],
    environment: "node",
    setupFiles: ["tests/setup-env.ts"],
    testTimeout: 20000,
    // next-auth imports "next/server" without an extension; let Vite resolve it
    server: { deps: { inline: [/next-auth/, /@auth\/core/] } },
    env: { TZ: "Asia/Karachi", INTERNAL_API_KEY: "test-internal-key" },
  },
});
