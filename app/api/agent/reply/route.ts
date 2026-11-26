import { z } from "zod";
import { body, withInternal } from "@/server/http";
import { handleReply } from "@/server/agent";

const schema = z.object({
  conversationId: z.coerce.number().int(),
  messageId: z.coerce.string(),
  text: z.string().default(""),
  toolsUsed: z.array(z.string()).optional(),
  intermediateSteps: z.unknown().optional(),
  startedAt: z.coerce.number().optional(),
  dryRun: z.coerce.boolean().optional(),
});

/** Post the agent's answer to Chatwoot (unless DRY_RUN), with the safety guards, and log it. */
export const POST = withInternal(async (req) => handleReply(await body(req, schema)));
