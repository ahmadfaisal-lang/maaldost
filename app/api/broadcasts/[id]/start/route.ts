import { startBroadcast } from "@/server/automation";
import { withSession } from "@/server/http";
import { notifyWorkflow } from "@/server/workflows";

export const POST = withSession(async (_req, ctx, params) => {
  const r = await startBroadcast(ctx.dealerId, params.id);
  const triggered = await notifyWorkflow("price-broadcast", { broadcastId: params.id, dealerId: ctx.dealerId });
  return { ok: true, ...r, workflowTriggered: triggered };
}, { roles: ["owner"] });
