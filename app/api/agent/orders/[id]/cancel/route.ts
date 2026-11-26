import { cancelOrder } from "@/server/orders";
import { withInternal } from "@/server/http";

/** Only allowed before dispatch. */
export const POST = withInternal(async (_req, ctx, params) => cancelOrder(ctx.dealerId, params.id));
