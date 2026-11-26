import { z } from "zod";
import { body, withInternal } from "@/server/http";
import { ackHandoff } from "@/server/automation";

const schema = z.object({ handoffId: z.string().uuid(), pinged: z.boolean().optional(), afterHoursNotice: z.boolean().optional() });

export const POST = withInternal(async (req) => {
  const b = await body(req, schema);
  await ackHandoff(b.handoffId, b);
  return { ok: true };
});
