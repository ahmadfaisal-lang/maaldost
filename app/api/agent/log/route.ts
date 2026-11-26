import { z } from "zod";
import { body, withInternal } from "@/server/http";
import { claimMessage, updateInteraction } from "@/server/agent";

const schema = z.object({
  mode: z.enum(["claim", "update"]).default("update"),
  chatwootMessageId: z.coerce.string(),
  conversationId: z.coerce.number().int().nullish(),
  farmerId: z.string().uuid().nullish(),
  inputType: z.enum(["text", "voice", "image"]).optional(),
  inputText: z.string().nullish(),
  transcript: z.string().nullish(),
  intent: z.string().nullish(),
  toolsUsed: z.array(z.string()).optional(),
  replyText: z.string().nullish(),
  handoff: z.boolean().optional(),
  handoffReason: z.enum(["asked_for_human", "animal_health", "complaint", "out_of_scope", "low_confidence", "payment_issue"]).nullish(),
  latencyMs: z.coerce.number().int().nullish(),
  dryRun: z.boolean().optional(),
});

/** mode=claim: check-and-insert for dedupe ({duplicate:true} if already handled). mode=update: patch fields. */
export const POST = withInternal(async (req, ctx) => {
  const b = await body(req, schema);
  if (b.mode === "claim") {
    const fresh = await claimMessage({
      dealerId: ctx.dealerId,
      chatwootMessageId: b.chatwootMessageId,
      chatwootConversationId: b.conversationId ?? null,
      farmerId: b.farmerId,
      inputType: b.inputType,
      inputText: b.inputText,
      dryRun: b.dryRun,
    });
    return { duplicate: !fresh };
  }
  const { mode: _m, chatwootMessageId, conversationId: _c, ...rest } = b;
  await updateInteraction(chatwootMessageId, rest as never);
  return { ok: true };
});
