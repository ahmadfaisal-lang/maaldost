import { stopBroadcast } from "@/server/automation";
import { withSession } from "@/server/http";

export const POST = withSession(async (_req, ctx, params) => {
  await stopBroadcast(ctx.dealerId, params.id);
  return { ok: true };
}, { roles: ["owner"] });
