import { z } from "zod";
import { body, query, withSession } from "@/server/http";
import { createFarmer, listFarmers } from "@/server/farmers";

export const GET = withSession(async (req, ctx) => {
  const q = query(req);
  return { farmers: await listFarmers(ctx.dealerId, { q: q.get("q") || undefined, areaId: q.get("areaId") || undefined, optIn: (q.get("optIn") as "reminders") || undefined, balance: (q.get("balance") as "owing") || undefined }) };
});

export const POST = withSession(async (req, ctx) => {
  const b = await body(req, z.object({ phone: z.string(), name: z.string().nullish(), village: z.string().nullish(), areaId: z.string().uuid().nullish(), creditLimit: z.coerce.number().int().min(0).optional() }));
  return createFarmer(ctx.dealerId, b);
}, { roles: ["owner", "staff"] });
