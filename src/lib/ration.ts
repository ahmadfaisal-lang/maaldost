/**
 * Deterministic ration calculator (plan Section 7.3).
 * Feed amounts come ONLY from the dealer's ration rules. The LLM must call this; it never invents amounts.
 */
import type { Species, Stage } from "@/db/schema";
import { rs, speciesUr, stageUr } from "./labels";

export interface RationRuleInput {
  species: Species;
  stage: Stage;
  baseKgPerDay: number;
  kgPerLitreMilk: number;
  maxKgPerDay: number;
  recommendedProductId?: string | null;
  isSample: boolean;
  notes?: string;
}

export interface HerdLineInput {
  species: Species;
  stage: Stage;
  count: number;
  avgMilkLitres?: number | null;
}

export interface RationProductInput {
  id: string;
  name: string;
  bagKg: number;
  pricePerBag: number;
}

export interface RationLineResult {
  species: Species;
  stage: Stage;
  count: number;
  milkLitres: number | null;
  kgPerAnimal: number;
  kgPerDay: number;
  ruleFound: boolean;
  capped: boolean;
  productId: string | null;
}

export interface RationProductResult {
  productId: string | null;
  productName: string | null;
  kgPerDay: number;
  bagKg: number | null;
  bagsPerMonth: number | null;
  pricePerBag: number | null;
  costPerMonth: number | null;
}

export interface RationResult {
  lines: RationLineResult[];
  totalKgPerDay: number;
  totalKgPerMonth: number;
  products: RationProductResult[];
  bagsPerMonth: number;
  costPerMonth: number;
  isSample: boolean;
  missing: string[];
  say: string;
}

export const DAYS_PER_MONTH = 30;
export const SAMPLE_NOTE = "Ye aam andaza hai, dealer se confirm kar lein.";

const round1 = (n: number) => Math.round(n * 10) / 10;

export function kgPerAnimal(rule: RationRuleInput, stage: Stage, milkLitres: number | null | undefined) {
  if (stage === "milking") {
    const milk = Math.max(0, milkLitres ?? 0);
    const raw = rule.baseKgPerDay + rule.kgPerLitreMilk * milk;
    const value = Math.min(rule.maxKgPerDay, raw);
    return { kg: round1(value), capped: raw > rule.maxKgPerDay };
  }
  return { kg: round1(Math.min(rule.maxKgPerDay, rule.baseKgPerDay)), capped: rule.baseKgPerDay > rule.maxKgPerDay };
}

export function calculateRation(
  herd: HerdLineInput[],
  rules: RationRuleInput[],
  products: RationProductInput[],
): RationResult {
  const missing: string[] = [];
  const lines: RationLineResult[] = [];
  let anySample = false;

  for (const line of herd) {
    if (!line.count || line.count <= 0) continue;
    const rule = rules.find((r) => r.species === line.species && r.stage === line.stage);
    if (!rule) {
      missing.push(`rule:${line.species}/${line.stage}`);
      lines.push({
        species: line.species,
        stage: line.stage,
        count: line.count,
        milkLitres: line.avgMilkLitres ?? null,
        kgPerAnimal: 0,
        kgPerDay: 0,
        ruleFound: false,
        capped: false,
        productId: null,
      });
      continue;
    }
    if (rule.isSample) anySample = true;
    if (line.stage === "milking" && (line.avgMilkLitres === null || line.avgMilkLitres === undefined)) {
      missing.push(`milk:${line.species}`);
    }
    const { kg, capped } = kgPerAnimal(rule, line.stage, line.avgMilkLitres);
    lines.push({
      species: line.species,
      stage: line.stage,
      count: line.count,
      milkLitres: line.avgMilkLitres ?? null,
      kgPerAnimal: kg,
      kgPerDay: round1(kg * line.count),
      ruleFound: true,
      capped,
      productId: rule.recommendedProductId ?? null,
    });
  }

  // group by recommended product
  const byProduct = new Map<string | null, number>();
  for (const l of lines) {
    if (!l.ruleFound) continue;
    byProduct.set(l.productId, (byProduct.get(l.productId) ?? 0) + l.kgPerDay);
  }
  const productResults: RationProductResult[] = [];
  for (const [productId, kgDay] of byProduct) {
    const p = productId ? products.find((x) => x.id === productId) : undefined;
    if (!p) {
      if (productId) missing.push(`product:${productId}`);
      productResults.push({
        productId,
        productName: null,
        kgPerDay: round1(kgDay),
        bagKg: null,
        bagsPerMonth: null,
        pricePerBag: null,
        costPerMonth: null,
      });
      continue;
    }
    const bags = Math.ceil((kgDay * DAYS_PER_MONTH) / p.bagKg - 1e-9);
    productResults.push({
      productId: p.id,
      productName: p.name,
      kgPerDay: round1(kgDay),
      bagKg: p.bagKg,
      bagsPerMonth: bags,
      pricePerBag: p.pricePerBag,
      costPerMonth: bags * p.pricePerBag,
    });
  }

  const totalKgPerDay = round1(lines.reduce((s, l) => s + l.kgPerDay, 0));
  const bagsPerMonth = productResults.reduce((s, p) => s + (p.bagsPerMonth ?? 0), 0);
  const costPerMonth = productResults.reduce((s, p) => s + (p.costPerMonth ?? 0), 0);

  const result: RationResult = {
    lines,
    totalKgPerDay,
    totalKgPerMonth: round1(totalKgPerDay * DAYS_PER_MONTH),
    products: productResults,
    bagsPerMonth,
    costPerMonth,
    isSample: anySample,
    missing,
    say: "",
  };
  result.say = rationSay(result);
  return result;
}

export function rationSay(r: RationResult): string {
  const found = r.lines.filter((l) => l.ruleFound);
  if (found.length === 0) {
    return "Is jaanwar/stage ke liye hamare paas feeding rule nahi hai. Hamara banda aap ko bata dega.";
  }
  const parts = found.map((l) => {
    const name = l.count === 1 ? speciesUr[l.species].one : speciesUr[l.species].many;
    const milk = l.stage === "milking" && l.milkLitres ? ` (${l.milkLitres} litre doodh)` : ` (${stageUr[l.stage]})`;
    return `${l.count} ${name}${milk}: ${l.kgPerAnimal} kg roz har ek`;
  });
  const lines = [parts.join("; ")];
  const prod = r.products.filter((p) => p.productName && p.bagsPerMonth);
  if (prod.length) {
    const p = prod
      .map((x) => `${x.productName}: ${x.bagsPerMonth} bori (${x.bagKg} kg) mahina, ${rs(x.costPerMonth ?? 0)}`)
      .join("; ");
    lines.push(`Kul ${r.totalKgPerDay} kg roz. ${p}.`);
  } else {
    lines.push(`Kul ${r.totalKgPerDay} kg roz (${r.totalKgPerMonth} kg mahina).`);
  }
  if (r.isSample) lines.push(SAMPLE_NOTE);
  return lines.join("\n");
}
