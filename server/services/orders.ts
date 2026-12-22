import { randomUUID } from "node:crypto";
import { formatDateUr, nextDeliveryDate } from "@shared/hours";
import { rs } from "@shared/labels";
import { canCancel, canTransition, computeTotals, creditCheck, orderCode, randomToken } from "@shared/orders";
import { isAffirmative } from "@shared/rules";
import { templates } from "@shared/templates";
import { escapeRegex } from "@shared/text";
import { wordSimilarity } from "@shared/text-rank";
import type { OrderSource, OrderStatus, PaymentMethod } from "@shared/types";
import {
  AreaModel,
  CounterModel,
  FarmerModel,
  LedgerEntryModel,
  OrderModel,
  PaymentModel,
  ProductModel,
  UserModel,
  type Area,
  type Farmer,
  type Order,
  type OrderItem,
  type Product,
} from "../db/models";
import { config } from "../lib/config";
import { HttpError } from "../routes/http";
import { findArea, getFarmer, orderLine } from "./farmers";
import { farmerBalance } from "./ledger";
import { hybridSearch } from "./search";
import { notifyWorkflow } from "./workflows";

export interface DraftItemInput {
  productId?: string;
  productName?: string;
  qtyBags: number;
}

async function resolveProduct(dealerId: string, item: DraftItemInput): Promise<Product | null> {
  if (item.productId) {
    const p = await ProductModel.findOne({ _id: item.productId, dealerId }).lean<Product>();
    if (p) return p;
  }
  if (!item.productName) return null;
  const name = item.productName.trim();
  const exact = await ProductModel.findOne({ dealerId, active: true, name: new RegExp(`^${escapeRegex(name)}$`, "i") }).lean<Product>();
  if (exact) return exact;
  // fuzzy name match (was pg_trgm word_similarity > 0.45)
  const active = await ProductModel.find({ dealerId, active: true }, { embedding: 0 }).lean<Product[]>();
  const best = active.map((p) => ({ p, s: wordSimilarity(name, p.name) })).sort((a, b) => b.s - a.s)[0];
  if (best && best.s > 0.45) return best.p;
  const s = await hybridSearch(dealerId, name, { limit: 3, useLlm: false, log: false });
  const top = s.results.find((r) => r.type === "product");
  if (!top) return null;
  return ProductModel.findById(top.id).lean<Product>();
}

/** Next order number from an atomic counter (first order is 1001, like the old Postgres sequence). */
export async function nextOrderNumber(): Promise<string> {
  const c = await CounterModel.findOneAndUpdate({ _id: "order_code" }, { $inc: { seq: 1 } }, { upsert: true, returnDocument: "after", setDefaultsOnInsert: true }).lean();
  if (c!.seq < 1001) {
    // fresh database: jump to 1001 once
    const bumped = await CounterModel.findOneAndUpdate({ _id: "order_code", seq: { $lt: 1001 } }, { $set: { seq: 1001 } }, { returnDocument: "after" }).lean();
    if (bumped) return String(bumped.seq);
    return nextOrderNumber();
  }
  return String(c!.seq);
}

export function trackUrl(o: Pick<Order, "publicToken">) {
  return `${config.appUrl}/track/${o.publicToken}`;
}

/** The tracking link for WhatsApp messages: null while the app has no public address (it would not open on a phone). */
export function farmerTrackUrl(o: Pick<Order, "publicToken">) {
  return config.appUrlIsPublic ? trackUrl(o) : null;
}

export async function getOrderWithItems(dealerId: string, orderId: string) {
  return OrderModel.findOne({ _id: orderId, dealerId }).lean<Order>();
}

function summaryText(o: Pick<Order, "code" | "total" | "subtotal" | "deliveryFee" | "deliveryDate" | "paymentMethod">, items: OrderItem[], areaName?: string | null) {
  const lines = items.map((i) => `${i.qtyBags} bori ${i.productName} = ${rs(i.lineTotal)}`);
  if (o.deliveryFee) lines.push(`Delivery${areaName ? ` (${areaName})` : ""}: ${rs(o.deliveryFee)}`);
  lines.push(`Total: ${rs(o.total)} · ${o.paymentMethod}`);
  if (o.deliveryDate) lines.push(`Delivery: ${formatDateUr(o.deliveryDate)}`);
  return lines.join("\n");
}

/**
 * Create or update the farmer's open draft (one draft per farmer). The returned summary is what the
 * agent shows; summaryShownAt is set so confirm can require it.
 */
export async function createOrUpdateDraft(
  dealerId: string,
  p: {
    farmerId: string;
    items: DraftItemInput[];
    areaId?: string | null;
    areaName?: string | null;
    address?: string | null;
    paymentMethod?: PaymentMethod | null;
    source?: OrderSource;
    conversationId?: number | null;
    lat?: number | null;
    lng?: number | null;
  },
) {
  const farmer = await getFarmer(dealerId, p.farmerId);
  if (!farmer) throw new HttpError(404, "Farmer not found");

  const resolved: { product: Product; qtyBags: number }[] = [];
  const unresolved: string[] = [];
  for (const it of p.items) {
    if (!it.qtyBags || it.qtyBags <= 0) continue;
    const prod = await resolveProduct(dealerId, it);
    if (prod) resolved.push({ product: prod, qtyBags: Math.round(it.qtyBags) });
    else unresolved.push(it.productName ?? it.productId ?? "?");
  }

  let area: Area | null = null;
  if (p.areaId) area = await AreaModel.findOne({ _id: p.areaId, dealerId }).lean<Area>();
  if (!area && p.areaName) area = await findArea(dealerId, p.areaName);
  if (!area && farmer.areaId) area = await AreaModel.findById(farmer.areaId).lean<Area>();

  const totals = computeTotals(
    resolved.map((r) => ({ qtyBags: r.qtyBags, unitPrice: r.product.pricePerBag })),
    area?.deliveryFee ?? 0,
  );
  const deliveryDate = nextDeliveryDate(area?.deliveryDays ?? []);
  const paymentMethod = p.paymentMethod ?? null;

  const missing: string[] = [];
  if (!resolved.length) missing.push("items");
  if (!area) missing.push("area");
  if (!paymentMethod) missing.push("paymentMethod");
  if (!p.address && !farmer.village) missing.push("address");

  const stockWarnings = resolved.filter((r) => r.product.stockBags < r.qtyBags).map((r) => `${r.product.name}: sirf ${r.product.stockBags} bori stock mein`);

  let credit: ReturnType<typeof creditCheck> | null = null;
  if (paymentMethod === "credit") credit = creditCheck(await farmerBalance(dealerId, farmer.id), farmer.creditLimit, totals.total);

  const items: OrderItem[] = resolved.map((r, i) => ({
    id: randomUUID(),
    productId: r.product.id,
    productName: r.product.name,
    bagKg: r.product.bagKg,
    qtyBags: r.qtyBags,
    unitPrice: r.product.pricePerBag,
    lineTotal: totals.lines[i].lineTotal,
  }));

  // reuse an existing draft for this farmer
  const existing = await OrderModel.findOne({ dealerId, farmerId: farmer.id, status: "draft" }).sort({ createdAt: -1 }).lean<Order>();
  const values = {
    areaId: area?.id ?? null,
    address: p.address ?? existing?.address ?? farmer.village ?? null,
    lat: p.lat ?? existing?.lat ?? null,
    lng: p.lng ?? existing?.lng ?? null,
    deliveryDate,
    paymentMethod: paymentMethod ?? "cash",
    subtotal: totals.subtotal,
    deliveryFee: totals.deliveryFee,
    total: totals.total,
    items: items.map(({ id, ...rest }) => ({ _id: id, ...rest })),
    chatwootConversationId: p.conversationId ?? existing?.chatwootConversationId ?? farmer.lastConversationId ?? null,
    summaryShownAt: new Date(),
    source: p.source ?? "whatsapp_ai",
  };

  let order: Order;
  if (existing) {
    order = (await OrderModel.findByIdAndUpdate(existing.id, { $set: values }, { returnDocument: "after" }).lean<Order>())!;
  } else {
    const n = await nextOrderNumber();
    order = (await OrderModel.create({ ...values, dealerId, farmerId: farmer.id, code: orderCode(n), status: "draft", publicToken: randomToken(12) })).toObject() as unknown as Order;
  }

  const summary = summaryText(order, items, area?.name);
  const blocking = missing.filter((m) => m !== "address");
  let say: string;
  if (blocking.length) {
    const ask: Record<string, string> = {
      items: "kaunsi wanda aur kitni bori",
      area: "delivery ka area",
      paymentMethod: "payment ka tareeqa (cash / JazzCash / Easypaisa / udhaar)",
    };
    say = `${items.length ? `${summary}\n` : ""}Bas ye bata dein: ${blocking.map((m) => ask[m]).join(", ")}.`;
  } else if (credit && !credit.allowed) {
    say = `${summary}\nUdhaar ki limit kaafi nahi (baqi limit ${rs(credit.available)}). Cash, JazzCash ya Easypaisa se kar lein?`;
  } else {
    say = `${summary}\nConfirm karein? (haan / nahi)`;
  }

  return {
    orderId: order._id,
    code: order.code,
    status: order.status,
    items: items.map((i) => ({ productId: i.productId, name: i.productName, qtyBags: i.qtyBags, unitPrice: i.unitPrice, lineTotal: i.lineTotal, bagKg: i.bagKg })),
    unresolvedProducts: unresolved,
    area: area ? { id: area.id, name: area.name, deliveryFee: area.deliveryFee } : null,
    address: order.address,
    paymentMethod,
    subtotal: order.subtotal,
    deliveryFee: order.deliveryFee,
    total: order.total,
    deliveryDate: order.deliveryDate,
    missing,
    stockWarnings,
    credit,
    readyToConfirm: blocking.length === 0 && (!credit || credit.allowed),
    summary,
    say,
  };
}

export async function confirmOrder(dealerId: string, orderId: string, p: { confirmedText?: string | null; byUserId?: string | null; skipTextCheck?: boolean }) {
  const o = await getOrderWithItems(dealerId, orderId);
  if (!o) throw new HttpError(404, "Order not found");
  if (o.status !== "draft") throw new HttpError(409, `Order ${o.code} is already ${o.status}`, { status: o.status });
  if (!p.skipTextCheck) {
    if (!o.summaryShownAt) throw new HttpError(409, "Show the order summary to the farmer first (create_order_draft).");
    if (!isAffirmative(p.confirmedText ?? "")) {
      throw new HttpError(409, "The farmer has not clearly said yes to the summary. Ask 'Confirm karein? (haan / nahi)'.");
    }
  }
  if (!o.items.length) throw new HttpError(409, "Order has no items");
  if (!o.areaId) throw new HttpError(409, "Delivery area missing");
  if (o.paymentMethod === "credit") {
    const f = await FarmerModel.findById(o.farmerId).lean<Farmer>();
    const c = creditCheck(await farmerBalance(dealerId, o.farmerId), f?.creditLimit ?? 0, o.total);
    if (!c.allowed) throw new HttpError(409, `Credit limit exceeded (available ${c.available})`, { credit: c });
  }
  const now = new Date();
  // atomic: only the first confirm of a draft wins (no double ledger entries)
  const updated = await OrderModel.findOneAndUpdate({ _id: o.id, status: "draft" }, { $set: { status: "confirmed", confirmedAt: now } }, { returnDocument: "after" }).lean<Order>();
  if (!updated) throw new HttpError(409, `Order ${o.code} was already confirmed`);
  await LedgerEntryModel.create({ dealerId, farmerId: o.farmerId, type: "debit", amount: o.total, orderId: o.id, note: `Order ${o.code}`, at: now, createdBy: p.byUserId ?? "ai" });
  for (const it of o.items) {
    await ProductModel.updateOne({ _id: it.productId }, [{ $set: { stockBags: { $max: [0, { $subtract: ["$stockBags", it.qtyBags] }] } } }], { updatePipeline: true });
  }
  const url = farmerTrackUrl(updated);
  await notifyWorkflow("order-confirmed", await orderConfirmedPayload(updated));
  return {
    orderId: o.id,
    code: o.code,
    status: "confirmed" as OrderStatus,
    total: o.total,
    deliveryDate: o.deliveryDate,
    trackUrl: url,
    say: templates.orderConfirmed({ code: o.code, total: o.total, deliveryDate: o.deliveryDate, trackUrl: url }),
  };
}

/** Everything the order-confirmed workflow needs, with texts built from shared/templates.ts. */
async function orderConfirmedPayload(o: Order) {
  const url = trackUrl(o); // staff open it on the shop computer
  const f = await FarmerModel.findById(o.farmerId).lean<Farmer>();
  const area = o.areaId ? await AreaModel.findById(o.areaId).lean<Area>() : null;
  const itemsText = o.items.map((i) => `${i.qtyBags} bori ${i.productName}`).join(", ");
  const mapUrl =
    o.lat && o.lng
      ? `https://maps.google.com/?q=${o.lat},${o.lng}`
      : `https://maps.google.com/?q=${encodeURIComponent([o.address, area?.name, config.tz.includes("Karachi") ? "Pakistan" : ""].filter(Boolean).join(", "))}`;
  return {
    orderId: o.id,
    code: o.code,
    farmerId: o.farmerId,
    conversationId: o.chatwootConversationId ?? f?.lastConversationId ?? null,
    trackUrl: url,
    source: o.source,
    notifyFarmer: o.source !== "whatsapp_ai",
    farmerText: templates.orderConfirmed({ code: o.code, total: o.total, deliveryDate: o.deliveryDate, trackUrl: farmerTrackUrl(o) }),
    noteText: `🧾 Order ${o.code} confirmed (${o.source.replace("_", " ")}): ${itemsText}. Total ${rs(o.total)} · ${o.paymentMethod}. Delivery ${o.deliveryDate ?? "-"}${area ? ` (${area.name})` : ""}. ${url}`,
    staffNumbers: config.outbound.staffNumbers,
    staffText: templates.staffAlertOrder({
      code: o.code,
      farmer: f?.name ?? "Farmer",
      phone: f?.phone ?? "",
      items: itemsText,
      total: o.total,
      area: area?.name,
      address: o.address,
      mapUrl,
      payment: o.paymentMethod,
    }),
  };
}

export async function cancelOrder(dealerId: string, orderId: string, byUserId?: string | null) {
  const o = await getOrderWithItems(dealerId, orderId);
  if (!o) throw new HttpError(404, "Order not found");
  if (!canCancel(o.status)) throw new HttpError(409, `Order ${o.code} is ${o.status} and can no longer be cancelled. Ask a staff member.`);
  const wasConfirmed = o.status === "confirmed";
  const done = await OrderModel.findOneAndUpdate({ _id: o.id, status: o.status }, { $set: { status: "cancelled", cancelledAt: new Date() } }).lean();
  if (!done) throw new HttpError(409, `Order ${o.code} changed meanwhile, try again`);
  if (wasConfirmed) {
    await LedgerEntryModel.create({ dealerId, farmerId: o.farmerId, type: "credit", amount: o.total, orderId: o.id, note: `Cancelled ${o.code}`, createdBy: byUserId ?? "ai" });
    for (const it of o.items) await ProductModel.updateOne({ _id: it.productId }, { $inc: { stockBags: it.qtyBags } });
    await notifyWorkflow("order-status-changed", {
      orderId: o.id,
      code: o.code,
      status: "cancelled",
      farmerId: o.farmerId,
      conversationId: o.chatwootConversationId,
      farmerText: templates.orderCancelled({ code: o.code }),
    });
  }
  return { orderId: o.id, code: o.code, status: "cancelled", say: templates.orderCancelled({ code: o.code }) };
}

export async function changeOrderStatus(dealerId: string, orderId: string, to: OrderStatus, byUserId?: string | null) {
  const o = await getOrderWithItems(dealerId, orderId);
  if (!o) throw new HttpError(404, "Order not found");
  if (to === "cancelled") return cancelOrder(dealerId, orderId, byUserId);
  if (to === "confirmed" && o.status === "draft") return confirmOrder(dealerId, orderId, { skipTextCheck: true, byUserId });
  if (!canTransition(o.status, to)) throw new HttpError(409, `Cannot move ${o.code} from ${o.status} to ${to}`);
  const set: Partial<Order> = { status: to };
  if (to === "dispatched") set.dispatchedAt = new Date();
  if (to === "delivered") set.deliveredAt = new Date();
  await OrderModel.updateOne({ _id: o.id }, { $set: set });
  const area = o.areaId ? await AreaModel.findById(o.areaId).lean<Area>() : null;
  const riderId = o.riderUserId ?? area?.riderUserId;
  const rider = riderId ? await UserModel.findById(riderId, { name: 1, phone: 1 }).lean() : null;
  await notifyWorkflow("order-status-changed", {
    orderId: o.id,
    code: o.code,
    status: to,
    conversationId: o.chatwootConversationId,
    farmerId: o.farmerId,
    rider: rider?.name ?? null,
    riderPhone: rider?.phone ?? null,
    farmerText: to === "dispatched" ? templates.orderDispatched({ code: o.code, rider: rider?.name, riderPhone: rider?.phone }) : templates.orderDelivered({ code: o.code }),
  });
  return { orderId: o.id, code: o.code, status: to };
}

export async function recentOrders(dealerId: string, farmerId: string, limit = 5) {
  const list = await OrderModel.find({ dealerId, farmerId }).sort({ createdAt: -1 }).limit(limit).lean<Order[]>();
  return list.map((o) => ({
    orderId: o.id,
    code: o.code,
    status: o.status,
    total: o.total,
    paymentMethod: o.paymentMethod,
    paymentStatus: o.paymentStatus,
    deliveryDate: o.deliveryDate,
    createdAt: o.createdAt,
    items: o.items.map(orderLine),
    trackUrl: farmerTrackUrl(o),
  }));
}

/** Orders with farmer/area names, bag counts and verified payments (dashboard lists). */
export async function listOrders(dealerId: string, filters: { status?: OrderStatus; farmerId?: string } = {}) {
  const where: Record<string, unknown> = { dealerId };
  if (filters.status) where.status = filters.status;
  if (filters.farmerId) where.farmerId = filters.farmerId;
  const orders = await OrderModel.find(where).sort({ createdAt: -1 }).limit(300).lean<Order[]>();
  const farmerIds = [...new Set(orders.map((o) => o.farmerId))];
  const areaIds = [...new Set(orders.map((o) => o.areaId).filter(Boolean))] as string[];
  const [farmers, areas, paid] = await Promise.all([
    FarmerModel.find({ _id: { $in: farmerIds } }, { name: 1, phone: 1 }).lean(),
    AreaModel.find({ _id: { $in: areaIds } }, { name: 1 }).lean(),
    PaymentModel.aggregate<{ _id: string; paid: number }>([
      { $match: { orderId: { $in: orders.map((o) => o.id) }, status: "verified" } },
      { $group: { _id: "$orderId", paid: { $sum: "$amount" } } },
    ]),
  ]);
  const fBy = new Map(farmers.map((f) => [f._id, f]));
  const aBy = new Map(areas.map((a) => [a._id, a.name]));
  const pBy = new Map(paid.map((p) => [p._id, p.paid]));
  return orders.map((o) => ({
    ...o,
    farmerName: fBy.get(o.farmerId)?.name ?? null,
    farmerPhone: fBy.get(o.farmerId)?.phone ?? null,
    areaName: (o.areaId && aBy.get(o.areaId)) || null,
    bags: o.items.reduce((s, i) => s + i.qtyBags, 0),
    paid: pBy.get(o.id) ?? 0,
  }));
}

/** Verified payments recalculate the order payment status. */
export async function refreshPaymentStatus(orderId: string) {
  const o = await OrderModel.findById(orderId).lean<Order>();
  if (!o) return;
  const sums = await PaymentModel.aggregate<{ _id: string; n: number }>([{ $match: { orderId } }, { $group: { _id: "$status", n: { $sum: "$amount" } } }]);
  const paid = sums.find((s) => s._id === "verified")?.n ?? 0;
  const claimed = sums.find((s) => s._id === "claimed")?.n ?? 0;
  const status = paid >= o.total && o.total > 0 ? "paid" : paid > 0 ? "partial" : claimed > 0 ? "claimed" : "unpaid";
  await OrderModel.updateOne({ _id: orderId }, { $set: { paymentStatus: status } });
}
