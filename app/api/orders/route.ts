import { z } from "zod";
import { body, query, withSession, HttpError } from "@/server/http";
import { confirmOrder, createOrUpdateDraft, listOrders } from "@/server/orders";
import type { OrderStatus } from "@/db/schema";

export const GET = withSession(async (req, ctx) => {
  const q = query(req);
  const rows = await listOrders(ctx.dealerId, { status: (q.get("status") as OrderStatus) || undefined, farmerId: q.get("farmerId") || undefined });
  return { orders: rows.map((r) => ({ ...r.o, farmerName: r.farmerName, farmerPhone: r.farmerPhone, areaName: r.areaName, bags: r.bags, paid: r.paid })) };
});

/** Manual order from the dashboard: creates the draft and confirms it. */
export const POST = withSession(async (req, ctx) => {
  const b = await body(
    req,
    z.object({
      farmerId: z.string().uuid(),
      items: z.array(z.object({ productId: z.string().uuid(), qtyBags: z.coerce.number().int().min(1) })).min(1),
      areaId: z.string().uuid(),
      address: z.string().nullish(),
      paymentMethod: z.enum(["cash", "jazzcash", "easypaisa", "bank", "credit"]).default("cash"),
      confirm: z.boolean().default(true),
    }),
  );
  const d = await createOrUpdateDraft(ctx.dealerId, { ...b, source: "dashboard" });
  if (!b.confirm) return d;
  if (!d.readyToConfirm) throw new HttpError(409, "Order incomplete", { missing: d.missing, credit: d.credit });
  return confirmOrder(ctx.dealerId, d.orderId, { skipTextCheck: true, byUserId: ctx.userId });
}, { roles: ["owner", "staff"] });
