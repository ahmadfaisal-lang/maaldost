import path from "node:path";
import tailwindcss from "@tailwindcss/vite";
import react from "@vitejs/plugin-react";
import { defineConfig, loadEnv } from "vite";

const root = path.resolve(import.meta.dirname, "..");

export default defineConfig(({ mode }) => {
  const env = loadEnv(mode, root, "");
  // dev: Vite serves the React app on WEB_PORT and proxies /api to the Express server on API_PORT
  const apiPort = Number(env.API_PORT || 4000);
  return {
    root: import.meta.dirname,
    envDir: root,
    plugins: [react(), tailwindcss()],
    resolve: {
      alias: {
        "@": path.resolve(import.meta.dirname, "src"),
        "@shared": path.resolve(root, "shared"),
      },
    },
    server: {
      port: Number(env.WEB_PORT || 3000),
      strictPort: true,
      proxy: { "/api": { target: `http://localhost:${apiPort}`, changeOrigin: false } },
    },
    build: { outDir: "dist", emptyOutDir: true, sourcemap: true, chunkSizeWarningLimit: 900 },
  };
});
