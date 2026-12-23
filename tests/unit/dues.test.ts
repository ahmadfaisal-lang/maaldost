import { describe, expect, it } from "vitest";
import { orderDues } from "@shared/dues";
import { templates } from "@shared/templates";

const o = (id: string, total: number, verified = 0, claimed = 0) => ({ id, total, verified, claimed });
const run = (orders: ReturnType<typeof o>[], balance: number) => orderDues(orders, balance).map((d) => `${d.id} ${d.status} ${d.due}`);

describe("orderDues", () => {
  it("payments made for an order", () => {
    expect(run([o("a", 100), o("b", 50, 20), o("c", 30, 30)], 130)).toEqual(["a unpaid 100", "b partial 30", "c paid 0"]);
  });
  it("money without an order pays the oldest first", () => {
    expect(run([o("a", 100), o("b", 50)], 30)).toEqual(["a paid 0", "b partial 30"]);
    expect(run([o("a", 180300), o("b", 118300, 118)], 0)).toEqual(["a paid 0", "b paid 0"]);
  });
  it("older udhaar never makes an order look more paid", () => {
    expect(run([o("a", 100)], 900)).toEqual(["a unpaid 100"]);
  });
  it("a screenshot waiting for a check is not asked for again", () => {
    expect(run([o("a", 100, 0, 100)], 100)).toEqual(["a claimed 0"]);
  });
  it("overpaid or in advance", () => {
    expect(run([o("a", 100, 150), o("b", 80)], 30)).toEqual(["a paid 0", "b partial 30"]);
    expect(run([o("a", 100)], -40)).toEqual(["a paid 0"]);
  });
});

it("the payment reminder names the amount and the orders", () => {
  const t = templates.credit({ name: "Ali Raza", balance: 18200, orders: ["MD-1"], dealer: "Shop" });
  expect(t).toContain("Rs 18,200 baqi hai (order MD-1)");
  expect(templates.credit({ name: null, balance: 500, dealer: "Shop" })).not.toContain("order");
});
