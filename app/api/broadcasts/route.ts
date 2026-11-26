import { z } from "zod";
import { body, withSession } from "@/server/http";
import { desc, eq } from "drizzle-orm";
import { db } from "@/db";
import { broadcasts } from "@/db/schema";

export const GET = withSession(async (_req, ctx) => ({ broadcasts: await db.select().from(broadcasts).where(eq(broadcasts.dealerId, ctx.dealerId)).orderBy(desc(broadcasts.createdAt)) }));
export const POST = withSession(async (req, ctx) => {
  const b = await body(req, z.object({ text: z.string().min(3).max(1000), productIds: z.array(z.string().uuid()).default([]) }));
  return (await db.insert(broadcasts).values({ ...b, dealerId: ctx.dealerId, createdBy: ctx.userId }).returning())[0];
}, { roles: ["owner"] });
