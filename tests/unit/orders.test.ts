import { describe, expect, it } from "vitest";
import { canCancel, canTransition, computeTotals, creditCheck, parsePaymentMethod } from "@shared/orders";
import { matchPaymentToOrder, type MatchableOrder } from "@shared/payment-match";

describe("computeTotals", () => {
  it("sums lines and delivery fee", () => {
    const t = computeTotals(
      [
        { qtyBags: 10, unitPrice: 3150 },
        { qtyBags: 2, unitPrice: 4200 },
      ],
      300,
    );
    expect(t.subtotal).toBe(31500 + 8400);
    expect(t.total).toBe(31500 + 8400 + 300);
    expect(t.lines[0].lineTotal).toBe(31500);
  });
  it("no fee for an empty order", () => {
    expect(computeTotals([], 300).total).toBe(0);
  });
});

describe("creditCheck", () => {
  it("allows within limit", () => {
    expect(creditCheck(10_000, 50_000, 30_000)).toMatchObject({ allowed: true, available: 40_000 });
  });
  it("blocks over the limit", () => {
    expect(creditCheck(30_000, 50_000, 30_000)).toMatchObject({ allowed: false, available: 20_000 });
  });
  it("blocks when there is no credit limit", () => {
    expect(creditCheck(0, 0, 100).allowed).toBe(false);
  });
});

describe("status transitions", () => {
  it("allows the normal flow", () => {
    expect(canTransition("draft", "confirmed")).toBe(true);
    expect(canTransition("confirmed", "dispatched")).toBe(true);
    expect(canTransition("dispatched", "delivered")).toBe(true);
  });
  it("blocks cancel after dispatch", () => {
    expect(canCancel("dispatched")).toBe(false);
    expect(canCancel("delivered")).toBe(false);
    expect(canCancel("confirmed")).toBe(true);
    expect(canTransition("dispatched", "cancelled")).toBe(false);
  });
});

describe("parsePaymentMethod", () => {
  it.each([
    ["JazzCash", "jazzcash"],
    ["easy paisa", "easypaisa"],
    ["udhaar", "credit"],
    ["cash on delivery", "cash"],
    ["bank transfer", "bank"],
    ["something", null],
  ])("%s -> %s", (i, o) => expect(parsePaymentMethod(i)).toBe(o));
});

describe("matchPaymentToOrder", () => {
  const base = { paid: 0, status: "confirmed", paymentStatus: "unpaid", createdAt: new Date("2026-01-01") };
  const orders: MatchableOrder[] = [
    { ...base, id: "o1", code: "MD-1001", total: 12600, confirmedAt: new Date("2026-01-02") },
    { ...base, id: "o2", code: "MD-1002", total: 31800, confirmedAt: new Date("2026-01-03") },
    { ...base, id: "o3", code: "MD-1003", total: 5000, status: "cancelled", confirmedAt: null },
  ];
  it("matches the exact amount", () => {
    expect(matchPaymentToOrder(12600, orders)?.code).toBe("MD-1001");
  });
  it("ignores cancelled orders", () => {
    expect(matchPaymentToOrder(5000, orders)).toBeNull();
  });
  it("returns null for unrelated amounts when several orders are open", () => {
    expect(matchPaymentToOrder(777, orders)).toBeNull();
  });
  it("treats a smaller amount as partial when only one order is open", () => {
    expect(matchPaymentToOrder(6000, [orders[0]])?.code).toBe("MD-1001");
  });
});
