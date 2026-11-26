import { broadcastNext } from "@/server/automation";
import { query, withInternal } from "@/server/http";

/** Next batch of recipients (default 10). Returns recipients: [] when done or stopped. */
export const GET = withInternal(async (req, ctx, params) => {
  const size = Number(query(req).get("size") ?? 10);
  return broadcastNext(ctx.dealerId, params.id, Number.isFinite(size) ? size : 10);
});
