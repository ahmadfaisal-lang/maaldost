/** What is still to be paid on each order, so that it always agrees with the farmer's ledger balance. */
import type { PaymentStatus } from "./types";

export interface OrderMoney {
  id: string;
  total: number;
  /** verified payments made for this order */
  verified: number;
  /** payments for this order that staff have not checked yet */
  claimed: number;
}

export interface OrderDue {
  id: string;
  due: number;
  status: PaymentStatus;
}

/**
 * Money can also reach the ledger without an order ("on account", or a manual entry). The balance knows about it,
 * the orders do not: whatever the balance says is already paid goes to the oldest orders first.
 * `orders` = the farmer's placed orders, oldest first; `balance` = what the ledger says they owe.
 */
export function orderDues(orders: OrderMoney[], balance: number): OrderDue[] {
  const own = (o: OrderMoney) => Math.min(o.verified, o.total);
  let onAccount = Math.max(0, orders.reduce((s, o) => s + o.total - own(o), 0) - Math.max(0, balance));
  return orders.map((o) => {
    const extra = Math.min(onAccount, o.total - own(o));
    onAccount -= extra;
    const paid = own(o) + extra;
    return {
      id: o.id,
      due: Math.max(0, o.total - paid - o.claimed),
      status: paid >= o.total && o.total > 0 ? "paid" : paid > 0 ? "partial" : o.claimed > 0 ? "claimed" : "unpaid",
    };
  });
}
