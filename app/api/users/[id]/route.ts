import { z } from "zod";
import { body, withSession, HttpError } from "@/server/http";
import bcrypt from "bcryptjs";
import { and, eq } from "drizzle-orm";
import { db } from "@/db";
import { users } from "@/db/schema";

export const PATCH = withSession(async (req, ctx, params) => {
  const b = await body(req, z.object({ name: z.string().optional(), role: z.enum(["owner", "staff", "rider"]).optional(), phone: z.string().nullish(), chatwootAgentId: z.coerce.number().int().nullish(), password: z.string().min(8).optional() }));
  const { password, ...rest } = b;
  const set = { ...rest, ...(password ? { passwordHash: await bcrypt.hash(password, 10) } : {}) };
  const [u] = await db.update(users).set(set).where(and(eq(users.dealerId, ctx.dealerId), eq(users.id, params.id))).returning();
  if (!u) throw new HttpError(404, "Not found");
  const { passwordHash: _p, ...out } = u;
  return out;
}, { roles: ["owner"] });

export const DELETE = withSession(async (_req, ctx, params) => {
  if (params.id === ctx.userId) throw new HttpError(400, "You cannot remove yourself");
  await db.delete(users).where(and(eq(users.dealerId, ctx.dealerId), eq(users.id, params.id)));
  return { ok: true };
}, { roles: ["owner"] });
