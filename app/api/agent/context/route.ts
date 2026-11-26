import { z } from "zod";
import { body, withInternal } from "@/server/http";
import { buildContext } from "@/server/agent";

const schema = z.object({
  phone: z.string().min(5),
  conversationId: z.coerce.number().int().nullish(),
  contactName: z.string().nullish(),
});

export const POST = withInternal(async (req, ctx) => {
  const b = await body(req, schema);
  return buildContext(ctx.dealerId, { phone: b.phone, conversationId: b.conversationId, contactName: b.contactName });
});
