import { query, withSession, HttpError } from "@/server/http";
import { hybridSearch } from "@/server/search";

export const GET = withSession(async (req, ctx) => {
  const q = query(req).get("q");
  if (!q) throw new HttpError(400, "q required");
  return hybridSearch(ctx.dealerId, q, { limit: Number(query(req).get("limit") ?? 10), source: "tester" });
});
