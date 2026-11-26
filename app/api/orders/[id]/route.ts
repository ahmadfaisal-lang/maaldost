import { withSession, HttpError } from "@/server/http";
import { getOrderWithItems } from "@/server/orders";

export const GET = withSession(async (_req, ctx, params) => {
  const o = await getOrderWithItems(ctx.dealerId, params.id);
  if (!o) throw new HttpError(404, "Not found");
  return o;
});
