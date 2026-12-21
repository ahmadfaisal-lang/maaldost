import { calculateRation, type HerdLineInput } from "@shared/ration";
import { HerdModel, ProductModel, RationRuleModel, type Herd, type RationRule } from "../db/models";

export async function loadRationInputs(dealerId: string) {
  const rules = await RationRuleModel.find({ dealerId }).lean<RationRule[]>();
  const ids = rules.map((r) => r.recommendedProductId).filter((x): x is string => !!x);
  const prods = ids.length
    ? (await ProductModel.find({ dealerId, _id: { $in: ids } }, { name: 1, bagKg: 1, pricePerBag: 1 }).lean()).map((p) => ({
        id: p._id,
        name: p.name,
        bagKg: p.bagKg,
        pricePerBag: p.pricePerBag,
      }))
    : [];
  return { rules, products: prods };
}

export async function rationRulesAreSample(dealerId: string): Promise<boolean> {
  const rules = await RationRuleModel.find({ dealerId }, { isSample: 1 }).lean();
  return rules.length === 0 || rules.some((r) => r.isSample);
}

export async function calculateForHerd(dealerId: string, herd: HerdLineInput[]) {
  const { rules, products } = await loadRationInputs(dealerId);
  return calculateRation(herd, rules, products);
}

export async function farmerHerd(farmerId: string): Promise<HerdLineInput[]> {
  const rows = await HerdModel.find({ farmerId }).lean<Herd[]>();
  return rows.map((h) => ({ species: h.species, stage: h.stage, count: h.count, avgMilkLitres: h.avgMilkLitres }));
}

export async function calculateForFarmer(dealerId: string, farmerId: string) {
  return calculateForHerd(dealerId, await farmerHerd(farmerId));
}
