import { z } from "zod";
import { body, query, withSession } from "@/server/http";
import { desc, eq } from "drizzle-orm";
import { db } from "@/db";
import { payments } from "@/db/schema";
import { recordCashPayment } from "@/server/payments";

export const GET = withSession(async (req, ctx) => {
  const status = query(req).get("status");
  const rows = await db.select().from(payments).where(eq(payments.dealerId, ctx.dealerId)).orderBy(desc(payments.createdAt)).limit(300);
  return { payments: status ? rows.filter((p) => p.status === status) : rows };
});

export const POST = withSession(async (req, ctx) => {
  const b = await body(req, z.object({ farmerId: z.string().uuid(), amount: z.coerce.number().int().positive(), orderId: z.string().uuid().nullish(), method: z.enum(["cash", "jazzcash", "easypaisa", "bank"]).default("cash") }));
  return recordCashPayment(ctx.dealerId, ctx.userId, b);
}, { roles: ["owner", "staff"] });
