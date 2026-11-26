import { embedProduct } from "@/server/embeddings";
import { getProduct } from "@/server/products";
import { HttpError, withSession } from "@/server/http";

export const POST = withSession(async (_req, ctx, params) => {
  const p = await getProduct(ctx.dealerId, params.id);
  if (!p) throw new HttpError(404, "Not found");
  await embedProduct(p);
  return { ok: true };
}, { roles: ["owner", "staff"] });
