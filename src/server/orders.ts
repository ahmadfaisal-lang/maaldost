import { and, desc, eq, ilike, inArray, sql } from "drizzle-orm";
import { db } from "@/db";
import {
  areas,
  farmers,
  ledgerEntries,
  orderCodeSeq,
  orderItems,
  orders,
  payments,
  products,
  users,
  type Order,
  type OrderSource,
  type OrderStatus,
  type PaymentMethod,
} from "@/db/schema";
import { config } from "@/lib/config";
import { formatDateUr, nextDeliveryDate } from "@/lib/hours";
import { rs } from "@/lib/labels";
import { canCancel, canTransition, computeTotals, creditCheck, orderCode, randomToken } from "@/lib/orders";
import { isAffirmative } from "@/lib/rules";
import { templates } from "@/lib/templates";
import { HttpError } from "./http";
import { farmerBalance } from "./ledger";
import { findArea, getFarmer } from "./farmers";
import { hybridSearch } from "./search";
import { notifyWorkflow } from "./workflows";

export interface DraftItemInput {
  productId?: string;
  productName?: string;
  qtyBags: number;
}

async function resolveProduct(dealerId: string, item: DraftItemInput) {
  if (item.productId) {
    const [p] = await db.select().from(products).where(and(eq(products.dealerId, dealerId), eq(products.id, item.productId))).limit(1);
    if (p) return p;
  }
  if (!item.productName) return null;
  const name = item.productName.trim();
  const [exact] = await db
    .select()
    .from(products)
    .where(and(eq(products.dealerId, dealerId), eq(products.active, true), ilike(products.name, name)))
    .limit(1);
  if (exact) return exact;
  const [trgm] = await db
    .select()
    .from(products)
    .where(and(eq(products.dealerId, dealerId), eq(products.active, true), sql`word_similarity(${name}, ${products.name}) > 0.45`))
    .orderBy(desc(sql`word_similarity(${name}, ${products.name})`))
    .limit(1);
  if (trgm) return trgm;
  const s = await hybridSearch(dealerId, name, { limit: 3, useLlm: false, log: false });
  const top = s.results.find((r) => r.type === "product");
  if (!top) return null;
  const [p] = await db.select().from(products).where(eq(products.id, top.id)).limit(1);
  return p ?? null;
}

export async function nextOrderNumber(): Promise<string> {
  void orderCodeSeq;
  const rows = (await db.execute(sql`select nextval('order_code_seq')::text as n`)) as unknown as Array<{ n: string }>;
  return rows[0].n;
}

export function trackUrl(o: Pick<Order, "publicToken">) {
  return `${config.appUrl}/track/${o.publicToken}`;
}

export async function getOrderWithItems(dealerId: string, orderId: string) {
  const [o] = await db.select().from(orders).where(and(eq(orders.dealerId, dealerId), eq(orders.id, orderId))).limit(1);
  if (!o) return null;
  const items = await db.select().from(orderItems).where(eq(orderItems.orderId, o.id));
  return { ...o, items };
}

function summaryText(o: { code: string; total: number; subtotal: number; deliveryFee: number; deliveryDate: string | null; paymentMethod: string }, items: { qtyBags: number; productName: string; lineTotal: number }[], areaName?: string | null) {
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

  const resolved: { product: typeof products.$inferSelect; qtyBags: number }[] = [];
  const unresolved: string[] = [];
  for (const it of p.items) {
    if (!it.qtyBags || it.qtyBags <= 0) continue;
    const prod = await resolveProduct(dealerId, it);
    if (prod) resolved.push({ product: prod, qtyBags: Math.round(it.qtyBags) });
    else unresolved.push(it.productName ?? it.productId ?? "?");
  }

  let area = null as typeof areas.$inferSelect | null;
  if (p.areaId) area = (await db.select().from(areas).where(and(eq(areas.dealerId, dealerId), eq(areas.id, p.areaId))).limit(1))[0] ?? null;
  if (!area && p.areaName) area = await findArea(dealerId, p.areaName);
  if (!area && farmer.areaId) area = (await db.select().from(areas).where(eq(areas.id, farmer.areaId)).limit(1))[0] ?? null;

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
  if (paymentMethod === "credit") {
    credit = creditCheck(await farmerBalance(dealerId, farmer.id), farmer.creditLimit, totals.total);
  }

  // reuse an existing draft for this farmer
  const [existing] = await db
    .select()
    .from(orders)
    .where(and(eq(orders.dealerId, dealerId), eq(orders.farmerId, farmer.id), eq(orders.status, "draft")))
    .orderBy(desc(orders.createdAt))
    .limit(1);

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
    chatwootConversationId: p.conversationId ?? existing?.chatwootConversationId ?? farmer.lastConversationId ?? null,
    summaryShownAt: new Date(),
    source: p.source ?? "whatsapp_ai",
  } satisfies Partial<typeof orders.$inferInsert>;

  let order: Order;
  if (existing) {
    [order] = await db.update(orders).set(values).where(eq(orders.id, existing.id)).returning();
    await db.delete(orderItems).where(eq(orderItems.orderId, existing.id));
  } else {
    const n = await nextOrderNumber();
    [order] = await db
      .insert(orders)
      .values({ ...values, dealerId, farmerId: farmer.id, code: orderCode(n), status: "draft", publicToken: randomToken(12) })
      .returning();
  }
  const items = resolved.length
    ? await db
        .insert(orderItems)
        .values(
          resolved.map((r, i) => ({
            orderId: order.id,
            productId: r.product.id,
            productName: r.product.name,
            bagKg: r.product.bagKg,
            qtyBags: r.qtyBags,
            unitPrice: r.product.pricePerBag,
            lineTotal: totals.lines[i].lineTotal,
          })),
        )
        .returning()
    : [];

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
    orderId: order.id,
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

export async function confirmOrder(
  dealerId: string,
  orderId: string,
  p: { confirmedText?: string | null; byUserId?: string | null; skipTextCheck?: boolean },
) {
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
    const [f] = await db.select().from(farmers).where(eq(farmers.id, o.farmerId)).limit(1);
    const c = creditCheck(await farmerBalance(dealerId, o.farmerId), f?.creditLimit ?? 0, o.total);
    if (!c.allowed) throw new HttpError(409, `Credit limit exceeded (available ${c.available})`, { credit: c });
  }
  const now = new Date();
  const [updated] = await db.update(orders).set({ status: "confirmed", confirmedAt: now }).where(eq(orders.id, o.id)).returning();
  await db.insert(ledgerEntries).values({ dealerId, farmerId: o.farmerId, type: "debit", amount: o.total, orderId: o.id, note: `Order ${o.code}`, at: now, createdBy: p.byUserId ?? "ai" });
  for (const it of o.items) {
    await db.update(products).set({ stockBags: sql`greatest(0, ${products.stockBags} - ${it.qtyBags})` }).where(eq(products.id, it.productId));
  }
  const url = trackUrl(updated);
  await notifyWorkflow("order-confirmed", await orderConfirmedPayload(dealerId, updated, o.items, url));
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

/** Everything the order-confirmed workflow needs, with texts built from src/lib/templates.ts. */
async function orderConfirmedPayload(dealerId: string, o: Order, items: { qtyBags: number; productName: string }[], url: string) {
  const [f] = await db.select().from(farmers).where(eq(farmers.id, o.farmerId)).limit(1);
  const area = o.areaId ? (await db.select().from(areas).where(eq(areas.id, o.areaId)).limit(1))[0] : null;
  const itemsText = items.map((i) => `${i.qtyBags} bori ${i.productName}`).join(", ");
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
    farmerText: templates.orderConfirmed({ code: o.code, total: o.total, deliveryDate: o.deliveryDate, trackUrl: url }),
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
  await db.update(orders).set({ status: "cancelled", cancelledAt: new Date() }).where(eq(orders.id, o.id));
  if (wasConfirmed) {
    await db.insert(ledgerEntries).values({ dealerId, farmerId: o.farmerId, type: "credit", amount: o.total, orderId: o.id, note: `Cancelled ${o.code}`, createdBy: byUserId ?? "ai" });
    for (const it of o.items) {
      await db.update(products).set({ stockBags: sql`${products.stockBags} + ${it.qtyBags}` }).where(eq(products.id, it.productId));
    }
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
  const set: Partial<typeof orders.$inferInsert> = { status: to };
  if (to === "dispatched") set.dispatchedAt = new Date();
  if (to === "delivered") set.deliveredAt = new Date();
  await db.update(orders).set(set).where(eq(orders.id, o.id));
  let rider: { name: string; phone: string | null } | null = null;
  const area = o.areaId ? (await db.select().from(areas).where(eq(areas.id, o.areaId)).limit(1))[0] : null;
  const riderId = o.riderUserId ?? area?.riderUserId;
  if (riderId) rider = (await db.select({ name: users.name, phone: users.phone }).from(users).where(eq(users.id, riderId)).limit(1))[0] ?? null;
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
  const list = await db
    .select()
    .from(orders)
    .where(and(eq(orders.dealerId, dealerId), eq(orders.farmerId, farmerId)))
    .orderBy(desc(orders.createdAt))
    .limit(limit);
  const items = list.length ? await db.select().from(orderItems).where(inArray(orderItems.orderId, list.map((o) => o.id))) : [];
  return list.map((o) => ({
    orderId: o.id,
    code: o.code,
    status: o.status,
    total: o.total,
    paymentMethod: o.paymentMethod,
    paymentStatus: o.paymentStatus,
    deliveryDate: o.deliveryDate,
    createdAt: o.createdAt,
    items: items.filter((i) => i.orderId === o.id).map((i) => `${i.qtyBags} x ${i.productName}`),
    trackUrl: trackUrl(o),
  }));
}

export async function listOrders(dealerId: string, filters: { status?: OrderStatus; farmerId?: string } = {}) {
  const where = [eq(orders.dealerId, dealerId)];
  if (filters.status) where.push(eq(orders.status, filters.status));
  if (filters.farmerId) where.push(eq(orders.farmerId, filters.farmerId));
  return db
    .select({
      o: orders,
      farmerName: farmers.name,
      farmerPhone: farmers.phone,
      areaName: areas.name,
      bags: sql<number>`(select coalesce(sum(qty_bags),0) from order_items oi where oi.order_id = "orders"."id")::int`,
      paid: sql<number>`(select coalesce(sum(amount),0) from payments p where p.order_id = "orders"."id" and p.status = 'verified')::int`,
    })
    .from(orders)
    .innerJoin(farmers, eq(farmers.id, orders.farmerId))
    .leftJoin(areas, eq(areas.id, orders.areaId))
    .where(and(...where))
    .orderBy(desc(orders.createdAt))
    .limit(300);
}

/** Verified payments recalculate the order payment status. */
export async function refreshPaymentStatus(orderId: string) {
  const [o] = await db.select().from(orders).where(eq(orders.id, orderId)).limit(1);
  if (!o) return;
  const [{ paid, claimed }] = await db
    .select({
      paid: sql<number>`coalesce(sum(case when ${payments.status} = 'verified' then ${payments.amount} else 0 end),0)::int`,
      claimed: sql<number>`coalesce(sum(case when ${payments.status} = 'claimed' then ${payments.amount} else 0 end),0)::int`,
    })
    .from(payments)
    .where(eq(payments.orderId, orderId));
  const status = paid >= o.total && o.total > 0 ? "paid" : paid > 0 ? "partial" : claimed > 0 ? "claimed" : "unpaid";
  await db.update(orders).set({ paymentStatus: status }).where(eq(orders.id, orderId));
}
