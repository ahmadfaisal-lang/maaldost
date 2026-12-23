/** Payments that are due: per order and per farmer. The rules are in shared/dues.ts. */
import { orderDues, type OrderDue } from "@shared/dues";
import type { OrderStatus } from "@shared/types";
import { OrderModel, PaymentModel, type Order } from "../db/models";
import { balancesByFarmer, farmerBalance } from "./ledger";

const PLACED: OrderStatus[] = ["confirmed", "dispatched", "delivered"];

async function duesFor(orders: Order[], balances: Map<string, number>): Promise<Map<string, OrderDue>> {
  const sums = await PaymentModel.aggregate<{ _id: { o: string; s: string }; n: number }>([
    { $match: { orderId: { $in: orders.map((o) => o.id) }, status: { $in: ["verified", "claimed"] } } },
    { $group: { _id: { o: "$orderId", s: "$status" }, n: { $sum: "$amount" } } },
  ]);
  const paid = (id: string, s: string) => sums.find((x) => x._id.o === id && x._id.s === s)?.n ?? 0;
  const byFarmer = new Map<string, Order[]>();
  for (const o of orders) byFarmer.set(o.farmerId, [...(byFarmer.get(o.farmerId) ?? []), o]);
  const at = (o: Order) => new Date(o.confirmedAt ?? o.createdAt).getTime();
  const out = new Map<string, OrderDue>();
  for (const [farmerId, list] of byFarmer) {
    const money = list.sort((a, b) => at(a) - at(b)).map((o) => ({ id: o.id, total: o.total, verified: paid(o.id, "verified"), claimed: paid(o.id, "claimed") }));
    for (const d of orderDues(money, balances.get(farmerId) ?? 0)) out.set(d.id, d);
  }
  return out;
}

/** Placed orders that still need money, newest first. A screenshot waiting for a check counts as received. */
export async function unpaidOrders(dealerId: string): Promise<(Order & { due: number })[]> {
  const [list, balances] = await Promise.all([
    OrderModel.find({ dealerId, status: { $in: PLACED }, paymentStatus: { $ne: "paid" } }).sort({ confirmedAt: -1, createdAt: -1 }).lean<Order[]>(),
    balancesByFarmer(dealerId),
  ]);
  const dues = await duesFor([...list], balances);
  return list.map((o) => ({ ...o, due: dues.get(o.id)?.due ?? 0 })).filter((o) => o.due > 0);
}

/** Set every placed order of a farmer to paid / partial / claimed / unpaid. Call it after anything changes their ledger or payments. */
export async function refreshFarmerPayments(dealerId: string, farmerId: string) {
  const list = await OrderModel.find({ dealerId, farmerId, status: { $in: PLACED } }).lean<Order[]>();
  if (!list.length) return;
  const dues = await duesFor([...list], new Map([[farmerId, await farmerBalance(dealerId, farmerId)]]));
  await Promise.all(list.filter((o) => dues.get(o.id)!.status !== o.paymentStatus).map((o) => OrderModel.updateOne({ _id: o.id }, { $set: { paymentStatus: dues.get(o.id)!.status } })));
}

export interface PaymentDue {
  /** what the farmer owes, without payments that wait for a check */
  amount: number;
  /** codes of the unpaid orders, oldest first; empty when they do not explain the amount (old udhaar, for example) */
  orders: string[];
}

/** Everyone who has a payment due. */
export async function paymentsDue(dealerId: string): Promise<Map<string, PaymentDue>> {
  const [balances, orders, claims] = await Promise.all([
    balancesByFarmer(dealerId),
    unpaidOrders(dealerId),
    PaymentModel.aggregate<{ _id: string; n: number }>([{ $match: { dealerId, status: "claimed" } }, { $group: { _id: "$farmerId", n: { $sum: "$amount" } } }]),
  ]);
  const claimed = new Map(claims.map((c) => [c._id, c.n]));
  const out = new Map<string, PaymentDue>();
  for (const [farmerId, balance] of balances) {
    const amount = balance - (claimed.get(farmerId) ?? 0);
    if (amount <= 0) continue;
    const own = orders.filter((o) => o.farmerId === farmerId);
    out.set(farmerId, { amount, orders: own.reduce((s, o) => s + o.due, 0) === amount ? own.map((o) => o.code).reverse() : [] });
  }
  return out;
}
