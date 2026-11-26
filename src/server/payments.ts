import { and, desc, eq, inArray, sql } from "drizzle-orm";
import { db } from "@/db";
import { farmers, ledgerEntries, orders, payments, type PaymentMethod } from "@/db/schema";
import { config } from "@/lib/config";
import { rs } from "@/lib/labels";
import { matchPaymentToOrder } from "@/lib/payment-match";
import { templates } from "@/lib/templates";
import { HttpError } from "./http";
import { refreshPaymentStatus } from "./orders";
import { notifyWorkflow } from "./workflows";

export async function openOrdersForMatching(dealerId: string, farmerId: string) {
  const list = await db
    .select({
      o: orders,
      paid: sql<number>`(select coalesce(sum(amount),0) from payments p where p.order_id = "orders"."id" and p.status in ('verified','claimed'))::int`,
    })
    .from(orders)
    .where(and(eq(orders.dealerId, dealerId), eq(orders.farmerId, farmerId), inArray(orders.status, ["confirmed", "dispatched", "delivered"])))
    .orderBy(desc(orders.createdAt))
    .limit(20);
  return list.map((r) => ({ id: r.o.id, code: r.o.code, total: r.o.total, paid: Number(r.paid), status: r.o.status, paymentStatus: r.o.paymentStatus, confirmedAt: r.o.confirmedAt, createdAt: r.o.createdAt }));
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
    const [dup] = await db.select().from(payments).where(and(eq(payments.dealerId, dealerId), eq(payments.txnId, p.txnId))).limit(1);
    if (dup) {
      return { paymentId: dup.id, duplicate: true, matchedOrderId: dup.orderId, matchedOrderCode: null, amount: dup.amount, say: "Ye payment pehle hi mil chuki hai, staff confirm kar raha hai." };
    }
  }
  const paidAt = p.paidAt && !Number.isNaN(Date.parse(p.paidAt)) ? new Date(p.paidAt) : null;
  const [pay] = await db
    .insert(payments)
    .values({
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
    })
    .returning();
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
    paymentId: pay.id,
    duplicate: false,
    matchedOrderId: match?.id ?? null,
    matchedOrderCode: match?.code ?? null,
    amount: pay.amount,
    say: pay.amount > 0 ? templates.paymentClaimed({ amount: pay.amount, code: match?.code }) : "Screenshot mil gayi. Staff check kar ke confirm karega.",
  };
}

export async function verifyPayment(dealerId: string, paymentId: string, userId: string, patch: { amount?: number; orderId?: string | null } = {}) {
  const [pay] = await db.select().from(payments).where(and(eq(payments.dealerId, dealerId), eq(payments.id, paymentId))).limit(1);
  if (!pay) throw new HttpError(404, "Payment not found");
  if (pay.status !== "claimed") throw new HttpError(409, `Payment is already ${pay.status}`);
  const amount = patch.amount ?? pay.amount;
  if (!amount || amount <= 0) throw new HttpError(400, "Set the amount before verifying");
  const orderId = patch.orderId !== undefined ? patch.orderId : pay.orderId;
  await db.update(payments).set({ status: "verified", verifiedBy: userId, verifiedAt: new Date(), amount, orderId }).where(eq(payments.id, pay.id));
  await db.insert(ledgerEntries).values({ dealerId, farmerId: pay.farmerId, type: "credit", amount, orderId, paymentId: pay.id, note: `Payment ${pay.method}${pay.txnId ? ` ${pay.txnId}` : ""}`, createdBy: userId });
  let code: string | null = null;
  if (orderId) {
    await refreshPaymentStatus(orderId);
    code = (await db.select({ code: orders.code }).from(orders).where(eq(orders.id, orderId)).limit(1))[0]?.code ?? null;
  }
  const [f] = await db.select().from(farmers).where(eq(farmers.id, pay.farmerId)).limit(1);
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
  const [pay] = await db.select().from(payments).where(and(eq(payments.dealerId, dealerId), eq(payments.id, paymentId))).limit(1);
  if (!pay) throw new HttpError(404, "Payment not found");
  if (pay.status !== "claimed") throw new HttpError(409, `Payment is already ${pay.status}`);
  await db.update(payments).set({ status: "rejected", verifiedBy: userId, verifiedAt: new Date(), rejectReason: reason ?? null }).where(eq(payments.id, pay.id));
  if (pay.orderId) await refreshPaymentStatus(pay.orderId);
  return { ok: true };
}

/** Staff records a cash payment directly (already verified). */
export async function recordCashPayment(dealerId: string, userId: string, p: { farmerId: string; amount: number; orderId?: string | null; method?: PaymentMethod; note?: string }) {
  const [pay] = await db
    .insert(payments)
    .values({ dealerId, farmerId: p.farmerId, orderId: p.orderId ?? null, amount: p.amount, method: p.method ?? "cash", status: "verified", verifiedBy: userId, verifiedAt: new Date(), paidAt: new Date() })
    .returning();
  await db.insert(ledgerEntries).values({ dealerId, farmerId: p.farmerId, type: "credit", amount: p.amount, orderId: p.orderId ?? null, paymentId: pay.id, note: p.note ?? `Payment ${p.method ?? "cash"}`, createdBy: userId });
  if (p.orderId) await refreshPaymentStatus(p.orderId);
  return pay;
}
