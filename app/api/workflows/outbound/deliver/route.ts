import { z } from "zod";
import { body, withInternal } from "@/server/http";
import { deliverToFarmer } from "@/server/automation";

const schema = z.object({
  farmerId: z.string().uuid().nullish(),
  conversationId: z.coerce.number().int().nullish(),
  text: z.string().min(1).max(4000),
  kind: z.enum(["reorder", "credit", "price_update", "order_update", "after_hours", "payment_update", "agent"]),
  refId: z.string().nullish(),
  dryRun: z.coerce.boolean().optional(),
});

/** Post a message into the farmer's Chatwoot conversation (existing or new). WAHA delivers it to WhatsApp. */
export const POST = withInternal(async (req, ctx) => deliverToFarmer(ctx.dealerId, await body(req, schema)));
