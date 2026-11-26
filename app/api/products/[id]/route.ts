import { body, withSession, HttpError } from "@/server/http";
import { getProduct, productInput, productPriceHistory, updateProduct } from "@/server/products";

export const GET = withSession(async (_req, ctx, params) => {
  const p = await getProduct(ctx.dealerId, params.id);
  if (!p) throw new HttpError(404, "Not found");
  const { embedding: _e, ...rest } = p;
  return { ...rest, priceHistory: await productPriceHistory(ctx.dealerId, p.id) };
});

export const PATCH = withSession(async (req, ctx, params) => updateProduct(ctx.dealerId, params.id, await body(req, productInput.partial()), ctx.userId), { roles: ["owner", "staff"] });

export const DELETE = withSession(async (_req, ctx, params) => {
  await updateProduct(ctx.dealerId, params.id, { active: false }, ctx.userId);
  return { ok: true, deactivated: true };
}, { roles: ["owner"] });
