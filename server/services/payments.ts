import { rs } from "@shared/labels";
import { matchPaymentToOrder } from "@shared/payment-match";
import { templates } from "@shared/templates";
import type { PaymentMethod } from "@shared/types";
import { FarmerModel, LedgerEntryModel, OrderModel, PaymentModel, type Farmer, type Order, type Payment } from "../db/models";
import { config } from "../lib/config";
import { HttpError } from "../routes/http";
import { refreshPaymentStatus } from "./orders";
import { notifyWorkflow } from "./workflows";

/** Placed orders that still need money, newest first. A screenshot waiting for a check counts as received. */
export async function ordersAwaitingPayment(dealerId: string) {
  const list = await OrderModel.find({ dealerId, status: { $in: ["confirmed", "dispatched", "delivered"] }, paymentStatus: { $ne: "paid" } })
    .sort({ confirmedAt: -1, createdAt: -1 })
    .limit(200)
    .lean<Order[]>();
  const [farmers, sums] = await Promise.all([
    FarmerModel.find({ _id: { $in: [...new Set(list.map((o) => o.farmerId))] } }, { name: 1, phone: 1 }).lean(),
    PaymentModel.aggregate<{ _id: string; n: number }>([
      { $match: { orderId: { $in: list.map((o) => o.id) }, status: { $in: ["verified", "claimed"] } } },
      { $group: { _id: "$orderId", n: { $sum: "$amount" } } },
    ]),
  ]);
  const farmerBy = new Map(farmers.map((f) => [f._id, f]));
  const receivedBy = new Map(sums.map((s) => [s._id, s.n]));
  return list
    .map((o) => ({
      id: o.id,
      code: o.code,
      farmerId: o.farmerId,
      farmerName: farmerBy.get(o.farmerId)?.name ?? null,
      farmerPhone: farmerBy.get(o.farmerId)?.phone ?? null,
      items: o.items.map((i) => `${i.qtyBags} × ${i.productName}`).join(", "),
      total: o.total,
      due: o.total - (receivedBy.get(o.id) ?? 0),
      paymentMethod: o.paymentMethod,
      status: o.status,
      confirmedAt: o.confirmedAt ?? o.createdAt,
    }))
    .filter((o) => o.due > 0);
}

export async function openOrdersForMatching(dealerId: string, farmerId: string) {
  const list = await OrderModel.find({ dealerId, farmerId, status: { $in: ["confirmed", "dispatched", "delivered"] } })
    .sort({ createdAt: -1 })
    .limit(20)
    .lean<Order[]>();
  const paid = await PaymentModel.aggregate<{ _id: string; n: number }>([
    { $match: { orderId: { $in: list.map((o) => o.id) }, status: { $in: ["verified", "claimed"] } } },
    { $group: { _id: "$orderId", n: { $sum: "$amount" } } },
  ]);
  const paidBy = new Map(paid.map((p) => [p._id, p.n]));
  return list.map((o) => ({ id: o.id, code: o.code, total: o.total, paid: paidBy.get(o.id) ?? 0, status: o.status, paymentStatus: o.paymentStatus, confirmedAt: o.confirmedAt, createdAt: o.createdAt }));
}

export async function claimPayment(
  dealerId: string,
  p: {
    farmerId: string;
    amount: number | null;
    method?: string | null;
    txnId?: string | null;
    paidAt?: string | null;
    proofUrl?: string | null;
    extracted?: Record<string, unknown>;
    conversationId?: number | null;
    dryRun?: boolean;
  },
) {
  const open = await openOrdersForMatching(dealerId, p.farmerId);
  const match = matchPaymentToOrder(p.amount, open);
  const method: PaymentMethod = p.method === "jazzcash" || p.method === "easypaisa" || p.method === "bank" ? p.method : "bank";
  if (p.txnId) {
    const dup = await PaymentModel.findOne({ dealerId, txnId: p.txnId }).lean<Payment>();
    if (dup) {
      return { paymentId: dup.id, duplicate: true, matchedOrderId: dup.orderId, matchedOrderCode: null, amount: dup.amount, say: "Ye payment pehle hi mil chuki hai, staff confirm kar raha hai." };
    }
  }
  const paidAt = p.paidAt && !Number.isNaN(Date.parse(p.paidAt)) ? new Date(p.paidAt) : null;
  const pay = await PaymentModel.create({
    dealerId,
    farmerId: p.farmerId,
    orderId: match?.id ?? null,
    amount: Math.round(p.amount ?? 0),
    method,
    txnId: p.txnId ?? null,
    paidAt,
    proofUrl: p.proofUrl ?? null,
    extracted: p.extracted ?? null,
    status: "claimed",
    chatwootConversationId: p.conversationId ?? null,
  });
  if (match) await refreshPaymentStatus(match.id);
  await notifyWorkflow("payment-claimed", {
    paymentId: pay.id,
    amount: pay.amount,
    txnId: pay.txnId,
    method,
    orderCode: match?.code ?? null,
    farmerId: p.farmerId,
    conversationId: p.conversationId ?? null,
    noteText: `💰 Payment screenshot: ${rs(pay.amount)} via ${method}${pay.txnId ? `, txn ${pay.txnId}` : ""}${match ? `, matched to ${match.code}` : ", no matching order"}. Verify: ${config.appUrl}/payments`,
    labels: ["payment"],
    dryRun: p.dryRun,
  });
  return {
    paymentId: pay.id as string,
    duplicate: false,
    matchedOrderId: match?.id ?? null,
    matchedOrderCode: match?.code ?? null,
    amount: pay.amount,
    say: pay.amount > 0 ? templates.paymentClaimed({ amount: pay.amount, code: match?.code }) : "Screenshot mil gayi. Staff check kar ke confirm karega.",
  };
}

export async function verifyPayment(dealerId: string, paymentId: string, userId: string, patch: { amount?: number; orderId?: string | null } = {}) {
  const pay = await PaymentModel.findOne({ _id: paymentId, dealerId }).lean<Payment>();
  if (!pay) throw new HttpError(404, "Payment not found");
  if (pay.status !== "claimed") throw new HttpError(409, `Payment is already ${pay.status}`);
  const amount = patch.amount ?? pay.amount;
  if (!amount || amount <= 0) throw new HttpError(400, "Set the amount before verifying");
  const orderId = patch.orderId !== undefined ? patch.orderId : pay.orderId;
  // atomic: only one verify per claim (no double ledger credit)
  const done = await PaymentModel.findOneAndUpdate({ _id: pay.id, status: "claimed" }, { $set: { status: "verified", verifiedBy: userId, verifiedAt: new Date(), amount, orderId } }).lean();
  if (!done) throw new HttpError(409, "Payment was already handled");
  await LedgerEntryModel.create({ dealerId, farmerId: pay.farmerId, type: "credit", amount, orderId, paymentId: pay.id, note: `Payment ${pay.method}${pay.txnId ? ` ${pay.txnId}` : ""}`, createdBy: userId });
  let code: string | null = null;
  if (orderId) {
    await refreshPaymentStatus(orderId);
    code = (await OrderModel.findById(orderId, { code: 1 }).lean())?.code ?? null;
  }
  const f = await FarmerModel.findById(pay.farmerId).lean<Farmer>();
  await notifyWorkflow("payment-verified", {
    paymentId: pay.id,
    amount,
    orderCode: code,
    conversationId: pay.chatwootConversationId ?? f?.lastConversationId ?? null,
    farmerId: pay.farmerId,
    farmerText: templates.paymentVerified({ amount, code }),
  });
  return { ok: true, paymentId: pay.id, amount, orderCode: code };
}

export async function rejectPayment(dealerId: string, paymentId: string, userId: string, reason?: string) {
  const pay = await PaymentModel.findOne({ _id: paymentId, dealerId }).lean<Payment>();
  if (!pay) throw new HttpError(404, "Payment not found");
  if (pay.status !== "claimed") throw new HttpError(409, `Payment is already ${pay.status}`);
  await PaymentModel.updateOne({ _id: pay.id }, { $set: { status: "rejected", verifiedBy: userId, verifiedAt: new Date(), rejectReason: reason ?? null } });
  if (pay.orderId) await refreshPaymentStatus(pay.orderId);
  return { ok: true };
}

/** Staff records a payment directly (already verified), with the screenshot if there is one. */
export async function recordCashPayment(dealerId: string, userId: string, p: { farmerId: string; amount: number; orderId?: string | null; method?: PaymentMethod; note?: string; proofUrl?: string | null }) {
  if (p.orderId) {
    const o = await OrderModel.findOne({ _id: p.orderId, dealerId, farmerId: p.farmerId }, { code: 1, status: 1 }).lean();
    if (!o) throw new HttpError(404, "Order not found for this farmer");
    if (o.status === "draft" || o.status === "cancelled") throw new HttpError(409, `Order ${o.code} is ${o.status}`);
  }
  const pay = await PaymentModel.create({
    dealerId,
    farmerId: p.farmerId,
    orderId: p.orderId ?? null,
    amount: p.amount,
    method: p.method ?? "cash",
    status: "verified",
    verifiedBy: userId,
    verifiedAt: new Date(),
    paidAt: new Date(),
    proofUrl: p.proofUrl ?? null,
  });
  await LedgerEntryModel.create({ dealerId, farmerId: p.farmerId, type: "credit", amount: p.amount, orderId: p.orderId ?? null, paymentId: pay.id, note: p.note ?? `Payment ${p.method ?? "cash"}`, createdBy: userId });
  if (p.orderId) await refreshPaymentStatus(p.orderId);
  return pay.toJSON();
}
