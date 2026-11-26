import { z } from "zod";
import { body, withSession } from "@/server/http";
import bcrypt from "bcryptjs";
import { eq } from "drizzle-orm";
import { db } from "@/db";
import { users } from "@/db/schema";

export const GET = withSession(async (_req, ctx) => ({
  users: (await db.select().from(users).where(eq(users.dealerId, ctx.dealerId))).map(({ passwordHash: _p, ...u }) => u),
}), { roles: ["owner"] });

export const POST = withSession(async (req, ctx) => {
  const b = await body(req, z.object({ name: z.string().min(1), email: z.string().email(), password: z.string().min(8), role: z.enum(["owner", "staff", "rider"]).default("staff"), phone: z.string().nullish(), chatwootAgentId: z.coerce.number().int().nullish() }));
  const [u] = await db.insert(users).values({ ...b, email: b.email.toLowerCase(), dealerId: ctx.dealerId, passwordHash: await bcrypt.hash(b.password, 10) }).returning();
  const { passwordHash: _p, ...rest } = u;
  return rest;
}, { roles: ["owner"] });
