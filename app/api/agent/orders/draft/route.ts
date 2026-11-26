import { z } from "zod";
import { body, withInternal } from "@/server/http";
import { createOrUpdateDraft } from "@/server/orders";
import { parsePaymentMethod } from "@/lib/orders";

const schema = z.object({
  farmerId: z.string().uuid(),
  items: z
    .array(z.object({ productId: z.string().uuid().optional(), productName: z.string().max(120).optional(), qtyBags: z.coerce.number().int().min(1).max(10000) }))
    .min(1),
  areaId: z.string().uuid().nullish(),
  areaName: z.string().max(120).nullish(),
  address: z.string().max(300).nullish(),
  paymentMethod: z.string().max(40).nullish(),
  conversationId: z.coerce.number().int().nullish(),
});

export const POST = withInternal(async (req, ctx) => {
  const b = await body(req, schema);
  return createOrUpdateDraft(ctx.dealerId, {
    farmerId: b.farmerId,
    items: b.items,
    areaId: b.areaId,
    areaName: b.areaName,
    address: b.address,
    paymentMethod: parsePaymentMethod(b.paymentMethod),
    conversationId: b.conversationId,
    source: "whatsapp_ai",
  });
});
