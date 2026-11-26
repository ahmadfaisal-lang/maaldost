
import { body, withSession } from "@/server/http";
import { db } from "@/db";
import { areas } from "@/db/schema";
import { eq } from "drizzle-orm";
import { areaInput } from "@/server/schemas";

export const GET = withSession(async (_req, ctx) => ({ areas: await db.select().from(areas).where(eq(areas.dealerId, ctx.dealerId)) }));
export const POST = withSession(async (req, ctx) => (await db.insert(areas).values({ ...(await body(req, areaInput)), dealerId: ctx.dealerId }).returning())[0], { roles: ["owner"] });
