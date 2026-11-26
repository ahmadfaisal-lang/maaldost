/** Match an extracted payment (from a screenshot) to one of the farmer's open orders. */

export interface MatchableOrder {
  id: string;
  code: string;
  total: number;
  paid: number; // amount already verified/claimed against it
  status: string;
  paymentStatus: string;
  confirmedAt: Date | null;
  createdAt: Date;
}

export function matchPaymentToOrder(amount: number | null | undefined, orders: MatchableOrder[]): MatchableOrder | null {
  if (!amount || amount <= 0) return null;
  const open = orders.filter(
    (o) => o.status !== "cancelled" && o.status !== "draft" && o.paymentStatus !== "paid",
  );
  if (!open.length) return null;
  const tol = (n: number) => Math.max(1, Math.round(n * 0.01));
  const due = (o: MatchableOrder) => Math.max(0, o.total - o.paid);
  const newest = (a: MatchableOrder, b: MatchableOrder) =>
    (b.confirmedAt ?? b.createdAt).getTime() - (a.confirmedAt ?? a.createdAt).getTime();

  const exact = open.filter((o) => Math.abs(due(o) - amount) <= tol(due(o))).sort(newest);
  if (exact.length) return exact[0];
  const total = open.filter((o) => Math.abs(o.total - amount) <= tol(o.total)).sort(newest);
  if (total.length) return total[0];
  // partial payment: only when there is a single open order
  if (open.length === 1 && amount < due(open[0])) return open[0];
  return null;
}
