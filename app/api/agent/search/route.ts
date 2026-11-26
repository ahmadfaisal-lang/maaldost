import { z } from "zod";
import { body, withInternal } from "@/server/http";
import { hybridSearch, searchForAgent } from "@/server/search";

const schema = z.object({ query: z.string().min(1).max(500), limit: z.coerce.number().int().min(1).max(10).optional() });

export const POST = withInternal(async (req, ctx) => {
  const b = await body(req, schema);
  const r = await hybridSearch(ctx.dealerId, b.query, { limit: b.limit ?? 5, source: "agent" });
  return searchForAgent(r);
});
