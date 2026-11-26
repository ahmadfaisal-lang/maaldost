import { and, eq, inArray } from "drizzle-orm";
import { db } from "@/db";
import { herds, products, rationRules, type Species, type Stage } from "@/db/schema";
import { calculateRation, type HerdLineInput } from "@/lib/ration";

export async function loadRationInputs(dealerId: string) {
  const rules = await db.select().from(rationRules).where(eq(rationRules.dealerId, dealerId));
  const ids = rules.map((r) => r.recommendedProductId).filter((x): x is string => !!x);
  const prods = ids.length
    ? await db
        .select({ id: products.id, name: products.name, bagKg: products.bagKg, pricePerBag: products.pricePerBag })
        .from(products)
        .where(and(eq(products.dealerId, dealerId), inArray(products.id, ids)))
    : [];
  return { rules, products: prods };
}

export async function rationRulesAreSample(dealerId: string): Promise<boolean> {
  const rules = await db.select({ s: rationRules.isSample }).from(rationRules).where(eq(rationRules.dealerId, dealerId));
  return rules.length === 0 || rules.some((r) => r.s);
}

export async function calculateForHerd(dealerId: string, herd: HerdLineInput[]) {
  const { rules, products: prods } = await loadRationInputs(dealerId);
  return calculateRation(herd, rules, prods);
}

export async function farmerHerd(farmerId: string): Promise<HerdLineInput[]> {
  const rows = await db.select().from(herds).where(eq(herds.farmerId, farmerId));
  return rows.map((h) => ({ species: h.species as Species, stage: h.stage as Stage, count: h.count, avgMilkLitres: h.avgMilkLitres }));
}

export async function calculateForFarmer(dealerId: string, farmerId: string) {
  return calculateForHerd(dealerId, await farmerHerd(farmerId));
}
