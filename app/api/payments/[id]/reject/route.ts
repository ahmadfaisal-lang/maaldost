import { z } from "zod";
import { body, withSession } from "@/server/http";
import { rejectPayment } from "@/server/payments";

export const POST = withSession(async (req, ctx, params) => {
  const b = await body(req, z.object({ reason: z.string().max(300).optional() }));
  return rejectPayment(ctx.dealerId, params.id, ctx.userId, b.reason);
}, { roles: ["owner", "staff"] });
