import { activeBroadcasts } from "@/server/automation";
import { withInternal } from "@/server/http";

export const GET = withInternal(async (_req, ctx) => ({ broadcasts: (await activeBroadcasts(ctx.dealerId)).map((b) => ({ id: b.id, text: b.text })) }));
