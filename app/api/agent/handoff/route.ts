import { z } from "zod";
import { body, withInternal } from "@/server/http";
import { performHandoff } from "@/server/handoff";

const schema = z.object({
  conversationId: z.coerce.number().int(),
  farmerId: z.string().uuid().nullish(),
  reason: z.enum(["asked_for_human", "animal_health", "complaint", "out_of_scope", "low_confidence", "payment_issue"]),
  summary: z.string().max(2000).default(""),
  messageId: z.coerce.string().nullish(),
  dryRun: z.coerce.boolean().optional(),
});

export const POST = withInternal(async (req, ctx) => {
  const b = await body(req, schema);
  return performHandoff(ctx.dealerId, b);
});
