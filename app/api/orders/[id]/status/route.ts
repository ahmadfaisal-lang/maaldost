import { z } from "zod";
import { body, withSession, HttpError } from "@/server/http";
import { changeOrderStatus } from "@/server/orders";

/** Status transitions (confirmed -> dispatched -> delivered, or cancelled before dispatch). Notifies the farmer. */
export const POST = withSession(async (req, ctx, params) => {
  const b = await body(req, z.object({ status: z.enum(["confirmed", "dispatched", "delivered", "cancelled"]) }));
  if (ctx.role === "rider" && !["dispatched", "delivered"].includes(b.status)) throw new HttpError(403, "Riders can only mark dispatched/delivered");
  return changeOrderStatus(ctx.dealerId, params.id, b.status, ctx.userId);
}, { roles: ["owner", "staff", "rider"] });
