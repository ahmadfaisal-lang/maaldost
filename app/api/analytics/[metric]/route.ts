import { query, withSession, HttpError } from "@/server/http";
import { aiBreakdown, kpis, ordersPerDay, topProducts, topQueries, zeroResultQueries } from "@/server/analytics";

export const GET = withSession(async (req, ctx, params) => {
  const days = Number(query(req).get("days") ?? 30);
  switch (params.metric) {
    case "kpis":
      return { today: await kpis(ctx.dealerId, 1), week: await kpis(ctx.dealerId, 7) };
    case "orders-per-day":
      return ordersPerDay(ctx.dealerId, days);
    case "top-products":
      return topProducts(ctx.dealerId, days);
    case "ai":
      return aiBreakdown(ctx.dealerId, days);
    case "zero-result-queries":
      return zeroResultQueries(ctx.dealerId, days);
    case "top-queries":
      return topQueries(ctx.dealerId, days);
    default:
      throw new HttpError(404, "Unknown metric");
  }
});
