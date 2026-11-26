import { z } from "zod";
import { body, withInternal } from "@/server/http";
import { recordRun } from "@/server/workflows";

const schema = z.object({
  id: z.string().uuid().optional(),
  name: z.string().min(1).max(80),
  trigger: z.enum(["schedule", "webhook", "manual"]).optional(),
  status: z.enum(["running", "ok", "error"]),
  input: z.unknown().optional(),
  output: z.unknown().optional(),
  error: z.string().nullish(),
  executionId: z.coerce.string().nullish(),
});

export const POST = withInternal(async (req, ctx) => {
  const b = await body(req, schema);
  const row = await recordRun({ ...b, dealerId: ctx.dealerId });
  return { id: row.id, status: row.status };
});
