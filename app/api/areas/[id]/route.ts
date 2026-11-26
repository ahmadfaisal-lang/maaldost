import { body, withSession, HttpError } from "@/server/http";
import { and, eq } from "drizzle-orm";
import { db } from "@/db";
import { areas } from "@/db/schema";
import { areaInput } from "@/server/schemas";

export const PATCH = withSession(async (req, ctx, params) => {
  const [a] = await db.update(areas).set(await body(req, areaInput.partial())).where(and(eq(areas.dealerId, ctx.dealerId), eq(areas.id, params.id))).returning();
  if (!a) throw new HttpError(404, "Not found");
  return a;
}, { roles: ["owner"] });

export const DELETE = withSession(async (_req, ctx, params) => {
  await db.delete(areas).where(and(eq(areas.dealerId, ctx.dealerId), eq(areas.id, params.id)));
  return { ok: true };
}, { roles: ["owner"] });
