/** Route-handler helpers: auth (session or internal key), validation, uniform JSON errors. */
import { NextResponse, type NextRequest } from "next/server";
import { timingSafeEqual } from "node:crypto";
import { z, ZodError, type ZodType } from "zod";
import { auth } from "@/auth";
import type { Role } from "@/db/schema";
import { config } from "@/lib/config";
import { getDefaultDealerId } from "./dealers";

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
}
export interface InternalCtx {
  kind: "internal";
  dealerId: string;
}

export function internalKeyValid(given: string | null | undefined): boolean {
  const expected = config.internalApiKey;
  if (!expected || !given) return false;
  const a = Buffer.from(given);
  const b = Buffer.from(expected);
  return a.length === b.length && timingSafeEqual(a, b);
}

export async function getSessionCtx(): Promise<SessionCtx | null> {
  const s = await auth();
  if (!s?.user?.id || !s.user.dealerId) return null;
  return { kind: "session", userId: s.user.id, dealerId: s.user.dealerId, role: s.user.role, name: s.user.name ?? "" };
}

type Params = Record<string, string>;
type RouteCtx = { params: Promise<Params> };

export function withSession(
  handler: (req: NextRequest, ctx: SessionCtx, params: Params) => Promise<unknown>,
  opts: { roles?: Role[] } = {},
) {
  return async (req: NextRequest, route: RouteCtx) => {
    try {
      const ctx = await getSessionCtx();
      if (!ctx) throw new HttpError(401, "Not signed in");
      if (opts.roles && !opts.roles.includes(ctx.role)) throw new HttpError(403, "Not allowed for your role");
      const result = await handler(req, ctx, (await route?.params) ?? {});
      return result instanceof Response ? result : NextResponse.json(result ?? { ok: true });
    } catch (err) {
      return errorResponse(err);
    }
  };
}

export function withInternal(handler: (req: NextRequest, ctx: InternalCtx, params: Params) => Promise<unknown>) {
  return async (req: NextRequest, route: RouteCtx) => {
    try {
      if (!internalKeyValid(req.headers.get("x-internal-key"))) throw new HttpError(401, "Missing or wrong x-internal-key");
      const dealerHeader = req.headers.get("x-dealer-id");
      const dealerId = dealerHeader || (await getDefaultDealerId());
      if (!dealerId) throw new HttpError(503, "No dealer configured. Run pnpm seed.");
      const result = await handler(req, { kind: "internal", dealerId }, (await route?.params) ?? {});
      return result instanceof Response ? result : NextResponse.json(result ?? { ok: true });
    } catch (err) {
      return errorResponse(err);
    }
  };
}

export function errorResponse(err: unknown) {
  if (err instanceof HttpError) {
    return NextResponse.json({ ok: false, error: err.message, ...err.extra }, { status: err.status });
  }
  if (err instanceof ZodError) {
    return NextResponse.json({ ok: false, error: "Invalid input", issues: z.treeifyError(err) }, { status: 400 });
  }
  console.error("[api] unhandled error:", err);
  return NextResponse.json({ ok: false, error: (err as Error)?.message ?? "Internal error" }, { status: 500 });
}

export async function body<T>(req: NextRequest, schema: ZodType<T>): Promise<T> {
  let json: unknown = {};
  try {
    const text = await req.text();
    json = text ? JSON.parse(text) : {};
  } catch {
    throw new HttpError(400, "Body must be JSON");
  }
  return schema.parse(json);
}

export function query(req: NextRequest): URLSearchParams {
  return req.nextUrl.searchParams;
}
