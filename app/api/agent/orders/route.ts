import { query, withInternal } from "@/server/http";
import { recentOrders } from "@/server/orders";
import { HttpError } from "@/server/http";

export const GET = withInternal(async (req, ctx) => {
  const farmerId = query(req).get("farmerId");
  if (!farmerId) throw new HttpError(400, "farmerId required");
  const orders = await recentOrders(ctx.dealerId, farmerId, 5);
  return { orders, note: orders.length ? undefined : "No orders yet." };
});
