import { dailySummary } from "@/server/automation";
import { withInternal } from "@/server/http";

export const GET = withInternal(async (_req, ctx) => dailySummary(ctx.dealerId));
