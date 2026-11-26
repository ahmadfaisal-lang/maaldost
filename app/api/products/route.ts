import { body, query, withSession } from "@/server/http";
import { createProduct, listProducts, productInput } from "@/server/products";

export const GET = withSession(async (req, ctx) => {
  const q = query(req);
  return { products: await listProducts(ctx.dealerId, { category: q.get("category") || undefined, animal: q.get("animal") || undefined, purpose: q.get("purpose") || undefined }) };
});

export const POST = withSession(async (req, ctx) => createProduct(ctx.dealerId, await body(req, productInput), ctx.userId), { roles: ["owner", "staff"] });
