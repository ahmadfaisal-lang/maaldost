/** Express helpers: auth (session cookie or internal key), validation, uniform JSON errors. */
import { timingSafeEqual } from "node:crypto";
import type { ErrorRequestHandler, NextFunction, Request, RequestHandler, Response } from "express";
import jwt from "jsonwebtoken";
import { z, ZodError, type ZodType } from "zod";
import type { Role } from "@shared/types";
import { config } from "../lib/config";
import { UserModel } from "../db/models";
import { getDefaultDealerId } from "../services/dealers";

export class HttpError extends Error {
  constructor(
    public status: number,
    message: string,
    public extra?: Record<string, unknown>,
  ) {
    super(message);
  }
}

export interface SessionCtx {
  kind: "session";
  userId: string;
  dealerId: string;
  role: Role;
  name: string;
  email: string;
}
export interface InternalCtx {
  kind: "internal";
  dealerId: string;
}

export const SESSION_COOKIE = "maaldost_session";
const SESSION_DAYS = 14;

// ------------------------------------------------------------------ session (JWT in an httpOnly cookie)
export function signSession(u: { id: string; dealerId: string; role: Role; name: string; email: string }) {
  return jwt.sign({ uid: u.id, dealerId: u.dealerId, role: u.role, name: u.name, email: u.email }, config.authSecret, { expiresIn: `${SESSION_DAYS}d` });
}

export function setSessionCookie(res: Response, token: string) {
  res.cookie(SESSION_COOKIE, token, {
    httpOnly: true,
    sameSite: "lax",
    secure: config.isProd && config.appUrl.startsWith("https://"),
    maxAge: SESSION_DAYS * 86_400_000,
    path: "/",
  });
}

export function clearSessionCookie(res: Response) {
  res.clearCookie(SESSION_COOKIE, { path: "/" });
}

export function readSession(req: Request): SessionCtx | null {
  const token = req.cookies?.[SESSION_COOKIE];
  if (!token) return null;
  try {
    const p = jwt.verify(token, config.authSecret) as { uid: string; dealerId: string; role: Role; name: string; email: string };
    return { kind: "session", userId: p.uid, dealerId: p.dealerId, role: p.role, name: p.name ?? "", email: p.email ?? "" };
  } catch {
    return null;
  }
}

/**
 * The signed cookie plus a database check: a removed user (or a reseeded database) is signed out at once,
 * and a role change applies on the next request instead of after the 14-day cookie expires.
 */
export async function loadSession(req: Request): Promise<SessionCtx | null> {
  const s = readSession(req);
  if (!s) return null;
  const u = await UserModel.findOne({ _id: s.userId, dealerId: s.dealerId }, { role: 1, name: 1, email: 1 }).lean<{ role: Role; name: string; email: string }>();
  if (!u) return null;
  return { ...s, role: u.role, name: u.name, email: u.email };
}

export function internalKeyValid(given: string | null | undefined): boolean {
  const expected = config.internalApiKey;
  if (!expected || !given) return false;
  const a = Buffer.from(given);
  const b = Buffer.from(expected);
  return a.length === b.length && timingSafeEqual(a, b);
}

// ------------------------------------------------------------------ route wrappers
type Params = Record<string, string>;
type Handler<C> = (req: Request, ctx: C, params: Params, res: Response) => Promise<unknown>;

function send(res: Response, result: unknown) {
  if (res.headersSent) return;
  res.json(result ?? { ok: true });
}

const OFFICE: Role[] = ["owner", "staff"];
/** For the few routes a rider needs: their orders and the page frame around them. */
export const ANY_ROLE: { roles: Role[] } = { roles: ["owner", "staff", "rider"] };

/** Dashboard routes: signed-in owner or staff unless `roles` says otherwise, so a new route is closed to riders by default. */
export function withSession(handler: Handler<SessionCtx>, { roles = OFFICE }: { roles?: Role[] } = {}): RequestHandler {
  return async (req, res) => {
    const ctx = await loadSession(req);
    if (!ctx) throw new HttpError(401, "Not signed in");
    if (!roles.includes(ctx.role)) throw new HttpError(403, "Not allowed for your role");
    send(res, await handler(req, ctx, req.params as Params, res));
  };
}

/** n8n routes: x-internal-key header; dealer from x-dealer-id or the default dealer. */
export function withInternal(handler: Handler<InternalCtx>): RequestHandler {
  return async (req, res) => {
    if (!internalKeyValid(req.get("x-internal-key"))) throw new HttpError(401, "Missing or wrong x-internal-key");
    const dealerId = req.get("x-dealer-id") || (await getDefaultDealerId());
    if (!dealerId) throw new HttpError(503, "No dealer configured. Run pnpm seed.");
    send(res, await handler(req, { kind: "internal", dealerId }, req.params as Params, res));
  };
}

/** Public routes (landing, catalog, tracking). */
export function withPublic(handler: (req: Request, params: Params, res: Response) => Promise<unknown>): RequestHandler {
  return async (req, res) => send(res, await handler(req, req.params as Params, res));
}

// ------------------------------------------------------------------ errors + input
export const errorHandler: ErrorRequestHandler = (err, _req, res, _next: NextFunction) => {
  if (res.headersSent) return;
  if (err instanceof HttpError) {
    res.status(err.status).json({ ok: false, error: err.message, ...err.extra });
    return;
  }
  if (err instanceof ZodError) {
    res.status(400).json({ ok: false, error: "Invalid input", issues: z.treeifyError(err) });
    return;
  }
  if (err?.type === "entity.parse.failed") {
    res.status(400).json({ ok: false, error: "Body must be JSON" });
    return;
  }
  if (err?.code === 11000) {
    res.status(409).json({ ok: false, error: "Already exists", key: err.keyValue });
    return;
  }
  console.error("[api] unhandled error:", err);
  res.status(500).json({ ok: false, error: (err as Error)?.message ?? "Internal error" });
};

export function body<T>(req: Request, schema: ZodType<T>): T {
  return schema.parse(req.body ?? {});
}

export function query(req: Request): URLSearchParams {
  return new URL(req.originalUrl, "http://x").searchParams;
}
