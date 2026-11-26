
import { query, withInternal } from "@/server/http";
import { listProducts } from "@/server/products";

export const GET = withInternal(async (req, ctx) => {
  const q = query(req);
  const list = await listProducts(ctx.dealerId, {
    category: q.get("category") || undefined,
    animal: q.get("animal") || undefined,
    purpose: q.get("purpose") || undefined,
    activeOnly: true,
  });
  return {
    products: list.map((p) => ({
      productId: p.id,
      name: p.name,
      nameUr: p.nameUr,
      category: p.category,
      for: p.animalTypes,
      purpose: p.purpose,
      proteinPct: p.proteinPct,
      bagKg: p.bagKg,
      pricePerBag: p.pricePerBag,
      priceUpdatedAt: p.priceUpdatedAt,
      inStock: p.stockBags > 0,
      stockBags: p.stockBags,
      isSample: p.isSample,
    })),
  };
});
