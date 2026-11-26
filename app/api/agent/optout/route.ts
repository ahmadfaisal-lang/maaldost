import { z } from "zod";
import { body, withInternal } from "@/server/http";
import { optOut } from "@/server/farmers";
import { templates } from "@/lib/templates";

const schema = z.object({ farmerId: z.string().uuid() });

export const POST = withInternal(async (req, ctx) => {
  const b = await body(req, schema);
  await optOut(ctx.dealerId, b.farmerId);
  return { ok: true, say: templates.optedOut() };
});
