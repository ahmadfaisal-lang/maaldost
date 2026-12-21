/** Express app: JSON API under /api, the built React client (client/dist) for everything else. */
import { existsSync } from "node:fs";
import path from "node:path";
import cookieParser from "cookie-parser";
import express, { type Express } from "express";
import { agentRouter } from "./routes/agent";
import { authRouter } from "./routes/auth";
import { dashboardRouter } from "./routes/dashboard";
import { errorHandler } from "./routes/http";
import { publicRouter } from "./routes/public";
import { viewsRouter } from "./routes/views";
import { workflowsRouter } from "./routes/workflows";

export function createApp(opts: { clientDir?: string | null } = {}): Express {
  const app = express();
  app.disable("x-powered-by");
  app.set("trust proxy", 1);
  app.use(express.json({ limit: "2mb" }));
  app.use(express.urlencoded({ extended: true }));
  app.use(cookieParser());

  app.use("/api/auth", authRouter);
  app.use("/api/agent", agentRouter);
  app.use("/api/workflows", workflowsRouter);
  app.use("/api/public", publicRouter);
  app.use("/api/views", viewsRouter);
  app.use("/api", dashboardRouter);
  app.use("/api", (_req, res) => {
    res.status(404).json({ ok: false, error: "Not found" });
  });

  // the React app (production build); in dev Vite serves it and proxies /api here
  const clientDir = opts.clientDir === undefined ? path.resolve(process.cwd(), "client/dist") : opts.clientDir;
  if (clientDir && existsSync(path.join(clientDir, "index.html"))) {
    app.use(express.static(clientDir, { index: false, maxAge: "1h" }));
    app.get("/{*splat}", (_req, res) => res.sendFile(path.join(clientDir, "index.html")));
  }

  app.use(errorHandler);
  return app;
}
