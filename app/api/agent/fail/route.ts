import { z } from "zod";
import { body, withInternal } from "@/server/http";
import { handleAgentFailure } from "@/server/agent";

const schema = z.object({
  conversationId: z.coerce.number().int(),
  messageId: z.coerce.string(),
  error: z.string().optional(),
  dryRun: z.coerce.boolean().optional(),
});

export const POST = withInternal(async (req) => handleAgentFailure(await body(req, schema)));
