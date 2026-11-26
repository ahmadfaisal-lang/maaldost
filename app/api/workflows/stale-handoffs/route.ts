import { staleHandoffs } from "@/server/automation";
import { withInternal } from "@/server/http";

export const GET = withInternal(async (_req, ctx) => staleHandoffs(ctx.dealerId));
