/** Reorder estimate (plan Section 8): when will the last delivered feed run out? */

export interface ReorderInput {
  lastDeliveredAt: Date;
  deliveredKg: number; // Σ bags × bagKg of the last delivered order
  dailyUseKg: number; // ration total kg/day for the herd
  now: Date;
  lastReminderAt?: Date | null;
  optedIn: boolean;
  optedOut?: boolean;
}

export const REORDER_WINDOW_DAYS = 3;
export const REORDER_COOLDOWN_DAYS = 5;
export const REORDER_LOOKBACK_DAYS = 60;

const DAY = 86_400_000;

export function reorderEstimate(i: ReorderInput) {
  const daysSince = (i.now.getTime() - i.lastDeliveredAt.getTime()) / DAY;
  if (i.dailyUseKg <= 0) return { daysLeft: null, due: false, reason: "no_daily_use" as const };
  const daysOfStock = i.deliveredKg / i.dailyUseKg;
  const daysLeft = Math.round((daysOfStock - daysSince) * 10) / 10;
  if (daysSince > REORDER_LOOKBACK_DAYS) return { daysLeft, due: false, reason: "too_old" as const };
  if (!i.optedIn || i.optedOut) return { daysLeft, due: false, reason: "not_opted_in" as const };
  if (i.lastReminderAt && (i.now.getTime() - i.lastReminderAt.getTime()) / DAY < REORDER_COOLDOWN_DAYS) {
    return { daysLeft, due: false, reason: "cooldown" as const };
  }
  const due = daysLeft <= REORDER_WINDOW_DAYS;
  return { daysLeft, due, reason: due ? ("due" as const) : ("enough_stock" as const) };
}
