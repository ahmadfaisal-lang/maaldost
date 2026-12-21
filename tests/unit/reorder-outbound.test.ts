import { describe, expect, it } from "vitest";
import { reorderEstimate } from "@shared/reorder";
import { capRemaining, countsTowardCap, isAllowedKind, randomGapSeconds, stripLinksForFirstContact } from "@shared/outbound-core";
import { isOpenNow, nextDeliveryDate, nextOpening } from "@shared/hours";

const DAY = 86_400_000;
const now = new Date("2026-03-10T06:00:00Z"); // 11:00 PKT, Tuesday

describe("reorderEstimate", () => {
  it("is due when stock runs out within 3 days", () => {
    // 10 bags x 40kg = 400kg, 23.5 kg/day -> ~17 days; delivered 15 days ago -> ~2 days left
    const r = reorderEstimate({ lastDeliveredAt: new Date(now.getTime() - 15 * DAY), deliveredKg: 400, dailyUseKg: 23.5, now, optedIn: true });
    expect(r.daysLeft).toBeCloseTo(2, 0);
    expect(r.due).toBe(true);
  });
  it("is not due with plenty of stock", () => {
    const r = reorderEstimate({ lastDeliveredAt: new Date(now.getTime() - 2 * DAY), deliveredKg: 400, dailyUseKg: 23.5, now, optedIn: true });
    expect(r.due).toBe(false);
    expect(r.reason).toBe("enough_stock");
  });
  it("respects opt-in and cooldown", () => {
    const base = { lastDeliveredAt: new Date(now.getTime() - 15 * DAY), deliveredKg: 400, dailyUseKg: 23.5, now };
    expect(reorderEstimate({ ...base, optedIn: false }).reason).toBe("not_opted_in");
    expect(reorderEstimate({ ...base, optedIn: true, lastReminderAt: new Date(now.getTime() - 2 * DAY) }).reason).toBe("cooldown");
    expect(reorderEstimate({ ...base, optedIn: true, lastReminderAt: new Date(now.getTime() - 6 * DAY) }).due).toBe(true);
  });
  it("ignores deliveries older than 60 days", () => {
    const r = reorderEstimate({ lastDeliveredAt: new Date(now.getTime() - 70 * DAY), deliveredKg: 400, dailyUseKg: 23.5, now, optedIn: true });
    expect(r.reason).toBe("too_old");
  });
});

describe("outbound rules", () => {
  const farmer = { optInReminders: true, optInPriceUpdates: false, optedOutAt: null };
  it("needs the right opt-in", () => {
    expect(isAllowedKind(farmer, "reorder")).toBe(true);
    expect(isAllowedKind(farmer, "price_update")).toBe(false);
    expect(isAllowedKind({ ...farmer, optedOutAt: new Date() }, "reorder")).toBe(false);
    expect(isAllowedKind({ ...farmer, optedOutAt: new Date() }, "order_update")).toBe(true);
  });
  it("caps", () => {
    expect(capRemaining(29, 30)).toBe(1);
    expect(capRemaining(30, 30)).toBe(0);
    expect(capRemaining(45, 30)).toBe(0);
    expect(countsTowardCap("reorder")).toBe(true);
    expect(countsTowardCap("order_update")).toBe(false);
  });
  it("random gap stays in range", () => {
    for (let i = 0; i < 50; i++) {
      const g = randomGapSeconds(20, 60);
      expect(g).toBeGreaterThanOrEqual(20);
      expect(g).toBeLessThanOrEqual(60);
    }
    expect(randomGapSeconds(20, 60, () => 0)).toBe(20);
    expect(randomGapSeconds(20, 60, () => 1)).toBe(60);
  });
  it("strips links from first-contact messages only", () => {
    const t = "Naya rate dekhein https://example.com/x aur www.shop.pk";
    expect(stripLinksForFirstContact(t, false)).not.toMatch(/https|www/);
    expect(stripLinksForFirstContact(t, true)).toBe(t);
  });
});

describe("hours", () => {
  const hours = [0, 1, 2, 3, 4, 5, 6].map((day) => ({ day, open: "08:00", close: "20:00" }));
  it("isOpenNow in PKT", () => {
    expect(isOpenNow(hours, new Date("2026-03-10T06:00:00Z"))).toBe(true); // 11:00 PKT
    expect(isOpenNow(hours, new Date("2026-03-10T16:00:00Z"))).toBe(false); // 21:00 PKT
  });
  it("next opening", () => {
    const n = nextOpening(hours, new Date("2026-03-10T16:00:00Z"));
    expect(n).toMatchObject({ time: "08:00", isTomorrow: true });
  });
  it("next delivery date by weekday", () => {
    // Tuesday 2026-03-10 PKT; next Thursday is 2026-03-12
    expect(nextDeliveryDate(["thu"], new Date("2026-03-10T06:00:00Z"))).toBe("2026-03-12");
    expect(nextDeliveryDate(["tue"], new Date("2026-03-10T06:00:00Z"))).toBe("2026-03-17");
    expect(nextDeliveryDate([], new Date("2026-03-10T06:00:00Z"))).toBe("2026-03-11");
  });
});
