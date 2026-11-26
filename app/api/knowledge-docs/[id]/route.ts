import { withSession } from "@/server/http";
import { deleteDoc, docChunks, processDoc } from "@/server/knowledge";

export const GET = withSession(async (_req, ctx, params) => ({ chunks: await docChunks(ctx.dealerId, params.id) }));
export const POST = withSession(async (_req, ctx, params) => processDoc(ctx.dealerId, params.id), { roles: ["owner", "staff"] });
export const DELETE = withSession(async (_req, ctx, params) => {
  await deleteDoc(ctx.dealerId, params.id);
  return { ok: true };
}, { roles: ["owner"] });
