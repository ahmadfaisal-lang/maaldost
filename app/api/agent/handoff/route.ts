import { z } from "zod";
import { body, withInternal } from "@/server/http";
import { performHandoff } from "@/server/handoff";
import { optStr, optUuid } from "@/server/lenient";

const REASONS = ["asked_for_human", "animal_health", "complaint", "out_of_scope", "low_confidence", "payment_issue"] as const;
const schema = z.object({
  conversationId: z.coerce.number().int(),
  farmerId: optUuid,
  reason: z.preprocess((v) => (typeof v === "string" && (REASONS as readonly string[]).includes(v) ? v : "low_confidence"), z.enum(REASONS)),
  summary: z.preprocess((v) => (v == null ? "" : v), z.string().max(2000)),
  messageId: optStr(64),
  dryRun: z.preprocess((v) => v === true || v === "true", z.boolean()).optional(),
});

/** Chatwoot: private note with summary + labels + status open (+ assign). Returns {say} for the farmer. */
export const POST = withInternal(async (req, ctx) => {
  const b = await body(req, schema);
  return performHandoff(ctx.dealerId, b);
});
