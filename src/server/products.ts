import { and, asc, desc, eq } from "drizzle-orm";
import { z } from "zod";
import { db } from "@/db";
import { priceHistory, products } from "@/db/schema";
import { embedProduct } from "./embeddings";
import { HttpError } from "./http";

export const productInput = z.object({
  name: z.string().min(2).max(120),
  nameUr: z.string().max(120).nullish(),
  brand: z.string().max(80).nullish(),
  category: z.enum(["wanda", "khal", "binola", "chokar", "mineral_mix", "silage", "fodder", "other"]),
  animalTypes: z.array(z.enum(["buffalo", "cow", "goat", "sheep", "calf"])).default([]),
  purpose: z.array(z.enum(["milk", "fattening", "growth", "maintenance"])).default([]),
  proteinPct: z.coerce.number().min(0).max(100).nullish(),
  fatPct: z.coerce.number().min(0).max(100).nullish(),
  fiberPct: z.coerce.number().min(0).max(100).nullish(),
  bagKg: z.coerce.number().positive().max(500).default(40),
  pricePerBag: z.coerce.number().int().positive(),
  stockBags: z.coerce.number().int().min(0).default(0),
  active: z.boolean().default(true),
  description: z.string().max(2000).default(""),
  descriptionUr: z.string().max(2000).nullish(),
  imageUrl: z.string().url().nullish(),
});
export type ProductInput = z.infer<typeof productInput>;

export async function listProducts(dealerId: string, f: { category?: string; animal?: string; purpose?: string; activeOnly?: boolean } = {}) {
  const rows = await db
    .select()
    .from(products)
    .where(and(eq(products.dealerId, dealerId), f.activeOnly ? eq(products.active, true) : undefined))
    .orderBy(asc(products.category), asc(products.name));
  return rows.filter(
    (p) =>
      (!f.category || p.category === f.category) &&
      (!f.animal || p.animalTypes.includes(f.animal as never)) &&
      (!f.purpose || p.purpose.includes(f.purpose as never)),
  );
}

export async function getProduct(dealerId: string, id: string) {
  const [p] = await db.select().from(products).where(and(eq(products.dealerId, dealerId), eq(products.id, id))).limit(1);
  return p ?? null;
}

export async function createProduct(dealerId: string, input: ProductInput, userId?: string) {
  const [p] = await db.insert(products).values({ ...input, dealerId, isSample: false }).returning();
  await db.insert(priceHistory).values({ dealerId, productId: p.id, oldPrice: null, price: p.pricePerBag, changedBy: userId ?? null });
  await embedProduct(p);
  return p;
}

export async function updateProduct(dealerId: string, id: string, patch: Partial<ProductInput>, userId?: string) {
  const current = await getProduct(dealerId, id);
  if (!current) throw new HttpError(404, "Product not found");
  const set: Partial<typeof products.$inferInsert> = { ...patch };
  const priceChanged = patch.pricePerBag !== undefined && patch.pricePerBag !== current.pricePerBag;
  if (priceChanged) set.priceUpdatedAt = new Date();
  // editing a sample product makes it the dealer's own
  if (patch.name || patch.pricePerBag || patch.description) set.isSample = false;
  const [p] = await db.update(products).set(set).where(eq(products.id, id)).returning();
  if (priceChanged) {
    await db.insert(priceHistory).values({ dealerId, productId: id, oldPrice: current.pricePerBag, price: p.pricePerBag, changedBy: userId ?? null });
  }
  const textChanged = ["name", "nameUr", "brand", "category", "animalTypes", "purpose", "proteinPct", "description", "descriptionUr"].some(
    (k) => k in patch && JSON.stringify((patch as Record<string, unknown>)[k]) !== JSON.stringify((current as Record<string, unknown>)[k]),
  );
  if (textChanged || !current.embedding) await embedProduct(p);
  return p;
}

export async function productPriceHistory(dealerId: string, productId: string) {
  return db
    .select()
    .from(priceHistory)
    .where(and(eq(priceHistory.dealerId, dealerId), eq(priceHistory.productId, productId)))
    .orderBy(desc(priceHistory.changedAt));
}
