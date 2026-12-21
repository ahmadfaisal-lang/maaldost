import { describe, expect, it } from "vitest";
import { calculateRation, kgPerAnimal, SAMPLE_NOTE, type RationRuleInput } from "@shared/ration";

const rules: RationRuleInput[] = [
  { species: "buffalo", stage: "milking", baseKgPerDay: 1.5, kgPerLitreMilk: 0.4, maxKgPerDay: 8, recommendedProductId: "p1", isSample: true },
  { species: "buffalo", stage: "dry", baseKgPerDay: 1.5, kgPerLitreMilk: 0, maxKgPerDay: 2, recommendedProductId: "p2", isSample: true },
  { species: "cow", stage: "milking", baseKgPerDay: 1, kgPerLitreMilk: 0.4, maxKgPerDay: 7, recommendedProductId: "p1", isSample: false },
];
const products = [
  { id: "p1", name: "Doodh Plus Wanda 20% (sample)", bagKg: 40, pricePerBag: 3150 },
  { id: "p2", name: "Fattening Feed 16% (sample)", bagKg: 40, pricePerBag: 2850 },
];

describe("kgPerAnimal", () => {
  it("adds milk-based amount for milking animals", () => {
    expect(kgPerAnimal(rules[0], "milking", 8).kg).toBe(4.7); // 1.5 + 0.4*8
  });
  it("caps at maxKgPerDay", () => {
    const r = kgPerAnimal(rules[0], "milking", 30);
    expect(r.kg).toBe(8);
    expect(r.capped).toBe(true);
  });
  it("uses base for non-milking stages", () => {
    expect(kgPerAnimal(rules[1], "dry", 10).kg).toBe(1.5);
  });
});

describe("calculateRation", () => {
  it("5 buffaloes giving 8 litres", () => {
    const r = calculateRation([{ species: "buffalo", stage: "milking", count: 5, avgMilkLitres: 8 }], rules, products);
    expect(r.totalKgPerDay).toBe(23.5);
    expect(r.bagsPerMonth).toBe(18); // ceil(23.5*30/40) = ceil(17.625)
    expect(r.costPerMonth).toBe(18 * 3150);
    expect(r.isSample).toBe(true);
    expect(r.say).toContain(SAMPLE_NOTE);
    expect(r.say).toContain("5 bhainsein");
  });

  it("groups lines by recommended product", () => {
    const r = calculateRation(
      [
        { species: "buffalo", stage: "milking", count: 2, avgMilkLitres: 10 },
        { species: "buffalo", stage: "dry", count: 2 },
        { species: "cow", stage: "milking", count: 1, avgMilkLitres: 10 },
      ],
      rules,
      products,
    );
    // buffalo milking 5.5*2 = 11, cow 5*1 = 5 -> p1 16 kg/day -> 12 bags; dry 1.5*2 = 3 -> p2 3 kg/day -> 3 bags
    const p1 = r.products.find((p) => p.productId === "p1")!;
    const p2 = r.products.find((p) => p.productId === "p2")!;
    expect(p1.kgPerDay).toBe(16);
    expect(p1.bagsPerMonth).toBe(12);
    expect(p2.bagsPerMonth).toBe(3);
    expect(r.bagsPerMonth).toBe(15);
    expect(r.costPerMonth).toBe(12 * 3150 + 3 * 2850);
  });

  it("does not add the sample note when rules are real", () => {
    const r = calculateRation([{ species: "cow", stage: "milking", count: 1, avgMilkLitres: 10 }], rules, products);
    expect(r.isSample).toBe(false);
    expect(r.say).not.toContain(SAMPLE_NOTE);
  });

  it("reports missing rules and milk", () => {
    const r = calculateRation(
      [
        { species: "goat", stage: "milking", count: 3, avgMilkLitres: 1 },
        { species: "buffalo", stage: "milking", count: 1 },
      ],
      rules,
      products,
    );
    expect(r.missing).toContain("rule:goat/milking");
    expect(r.missing).toContain("milk:buffalo");
  });

  it("returns a safe message when nothing matches", () => {
    const r = calculateRation([{ species: "sheep", stage: "dry", count: 2 }], rules, products);
    expect(r.totalKgPerDay).toBe(0);
    expect(r.say).toMatch(/rule nahi/);
  });
});
