import { z } from "zod";
import { body, withSession } from "@/server/http";
import { verifyPayment } from "@/server/payments";

export const POST = withSession(async (req, ctx, params) => {
  const b = await body(req, z.object({ amount: z.coerce.number().int().positive().optional(), orderId: z.string().uuid().nullish() }));
  return verifyPayment(ctx.dealerId, params.id, ctx.userId, b);
}, { roles: ["owner", "staff"] });
