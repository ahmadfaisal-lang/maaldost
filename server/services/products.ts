import { z } from "zod";
import { PRODUCT_CATEGORIES, ANIMAL_TYPES, PURPOSES } from "@shared/types";
import { PriceHistoryModel, ProductModel, type PriceHistory, type Product } from "../db/models";
import { HttpError } from "../routes/http";
import { embedProduct } from "./embeddings";

export const productInput = z.object({
  name: z.string().min(2).max(120),
  nameUr: z.string().max(120).nullish(),
  brand: z.string().max(80).nullish(),
  category: z.enum(PRODUCT_CATEGORIES as [string, ...string[]]),
  animalTypes: z.array(z.enum(ANIMAL_TYPES as [string, ...string[]])).default([]),
  purpose: z.array(z.enum(PURPOSES as [string, ...string[]])).default([]),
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
  const where: Record<string, unknown> = { dealerId };
  if (f.activeOnly) where.active = true;
  if (f.category) where.category = f.category;
  if (f.animal) where.animalTypes = f.animal;
  if (f.purpose) where.purpose = f.purpose;
  return ProductModel.find(where, { embedding: 0 }).sort({ category: 1, name: 1 }).lean<Product[]>();
}

export async function getProduct(dealerId: string, id: string) {
  return ProductModel.findOne({ _id: id, dealerId }).lean<Product>();
}

export async function createProduct(dealerId: string, input: ProductInput, userId?: string) {
  const p = (await ProductModel.create({ ...input, dealerId, isSample: false } as Partial<Product>)).toObject() as unknown as Product;
  await PriceHistoryModel.create({ dealerId, productId: p.id, oldPrice: null, price: p.pricePerBag, changedBy: userId ?? null });
  await embedProduct(p);
  const { embedding: _e, ...rest } = p;
  return rest;
}

export async function updateProduct(dealerId: string, id: string, patch: Partial<ProductInput>, userId?: string) {
  const current = await getProduct(dealerId, id);
  if (!current) throw new HttpError(404, "Product not found");
  const set: Record<string, unknown> = { ...patch };
  const priceChanged = patch.pricePerBag !== undefined && patch.pricePerBag !== current.pricePerBag;
  if (priceChanged) set.priceUpdatedAt = new Date();
  // editing a sample product makes it the dealer's own
  if (patch.name || patch.pricePerBag || patch.description) set.isSample = false;
  const p = (await ProductModel.findByIdAndUpdate(id, { $set: set }, { returnDocument: "after" }).lean<Product>())!;
  if (priceChanged) {
    await PriceHistoryModel.create({ dealerId, productId: id, oldPrice: current.pricePerBag, price: p.pricePerBag, changedBy: userId ?? null });
  }
  const textChanged = ["name", "nameUr", "brand", "category", "animalTypes", "purpose", "proteinPct", "description", "descriptionUr"].some(
    (k) => k in patch && JSON.stringify((patch as Record<string, unknown>)[k]) !== JSON.stringify((current as unknown as Record<string, unknown>)[k]),
  );
  if (textChanged || !current.embedding?.length) await embedProduct(p);
  const { embedding: _e, ...rest } = p;
  return rest;
}

export async function productPriceHistory(dealerId: string, productId: string) {
  return PriceHistoryModel.find({ dealerId, productId }).sort({ changedAt: -1 }).lean<PriceHistory[]>();
}
