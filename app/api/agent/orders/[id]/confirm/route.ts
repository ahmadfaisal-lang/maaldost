import { z } from "zod";
import { body, withInternal } from "@/server/http";
import { confirmOrder } from "@/server/orders";

const schema = z.object({ confirmedText: z.string().max(1000) });

/**
 * Requires a draft whose summary was shown AND a clear yes in `confirmedText`.
 * The n8n tool sends the farmer's actual latest message here, not text written by the LLM.
 */
export const POST = withInternal(async (req, ctx, params) => {
  const b = await body(req, schema);
  return confirmOrder(ctx.dealerId, params.id, { confirmedText: b.confirmedText });
});
