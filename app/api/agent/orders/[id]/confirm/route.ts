import { z } from "zod";
import { body, withInternal } from "@/server/http";
import { confirmOrder } from "@/server/orders";

const schema = z.object({ confirmedText: z.string().max(500) });

/** Requires a draft whose summary was shown and a clear yes from the farmer. */
export const POST = withInternal(async (req, ctx, params) => {
  const b = await body(req, schema);
  return confirmOrder(ctx.dealerId, params.id, { confirmedText: b.confirmedText });
});
