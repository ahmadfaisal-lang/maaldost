import { z } from "zod";
import { parsePaymentMethod } from "@/lib/orders";
import { body, withInternal } from "@/server/http";
import { jsonArray, optStr, optUuid } from "@/server/lenient";
import { createOrUpdateDraft } from "@/server/orders";

const item = z.object({
  productId: z.preprocess((v) => (v === "" ? undefined : v), z.string().uuid().optional()),
  productName: z.preprocess((v) => (v === "" ? undefined : v), z.string().max(120).optional()),
  qtyBags: z.coerce.number().int().min(1).max(10000),
});
const schema = z.object({
  farmerId: z.string().uuid(),
  items: jsonArray(item).refine((v) => !!v && v.length > 0, "items: at least one {productName or productId, qtyBags}"),
  areaId: optUuid,
  areaName: optStr(120),
  address: optStr(300),
  paymentMethod: optStr(40),
  conversationId: z.preprocess((v) => (v === "" ? undefined : v), z.coerce.number().int().optional()),
});

/** Create/update the farmer's draft. Returns the summary to show and what is still missing. */
export const POST = withInternal(async (req, ctx) => {
  const b = await body(req, schema);
  return createOrUpdateDraft(ctx.dealerId, {
    farmerId: b.farmerId,
    items: b.items!,
    areaId: b.areaId,
    areaName: b.areaName,
    address: b.address,
    paymentMethod: parsePaymentMethod(b.paymentMethod),
    conversationId: b.conversationId,
    source: "whatsapp_ai",
  });
});
