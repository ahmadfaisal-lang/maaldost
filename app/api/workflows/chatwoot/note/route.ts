import { z } from "zod";
import { body, withInternal } from "@/server/http";
import { chatwoot } from "@/lib/chatwoot";
import { config } from "@/lib/config";

const schema = z.object({
  conversationId: z.coerce.number().int(),
  text: z.string().min(1).max(4000).optional(),
  labels: z.array(z.string()).optional(),
  dryRun: z.coerce.boolean().optional(),
});

/** Private note and/or labels on a Chatwoot conversation (used by order/payment workflows). */
export const POST = withInternal(async (req) => {
  const b = await body(req, schema);
  if (config.dryRun || b.dryRun) return { ok: true, dryRun: true };
  const out: Record<string, boolean> = {};
  if (b.text) out.note = (await chatwoot.privateNote(b.conversationId, b.text)).ok;
  if (b.labels?.length) out.labels = (await chatwoot.addLabels(b.conversationId, b.labels)).ok;
  return { ok: true, ...out };
});
