/** Data + actions behind the scheduled n8n workflows (plan Section 8). */
import { and, count, desc, eq, gte, inArray, isNull, lt, sql } from "drizzle-orm";
import { db } from "@/db";
import {
  aiInteractions,
  broadcastRecipients,
  broadcasts,
  farmers,
  handoffs,
  ledgerEntries,
  orderItems,
  orders,
  payments,
  products,
  reminders,
  searchLogs,
} from "@/db/schema";
import { chatwoot } from "@/lib/chatwoot";
import { config } from "@/lib/config";
import { isOpenNow, openingText, startOfZonedDay } from "@/lib/hours";
import { rs } from "@/lib/labels";
import type { OutboundKind } from "@/lib/outbound-core";
import { REORDER_COOLDOWN_DAYS, REORDER_LOOKBACK_DAYS, reorderEstimate } from "@/lib/reorder";
import { templates } from "@/lib/templates";
import { getDealer } from "./dealers";
import { balancesByFarmer } from "./ledger";
import { calculateForHerd, farmerHerd } from "./ration";

const DAY = 86_400_000;

// ---------------------------------------------------------------- reorder
export async function reorderDue(dealerId: string, now = new Date()) {
  const dealer = await getDealer(dealerId);
  const since = new Date(now.getTime() - REORDER_LOOKBACK_DAYS * DAY);
  const delivered = await db
    .select({ o: orders, f: farmers })
    .from(orders)
    .innerJoin(farmers, eq(farmers.id, orders.farmerId))
    .where(and(eq(orders.dealerId, dealerId), eq(orders.status, "delivered"), gte(orders.deliveredAt, since)))
    .orderBy(desc(orders.deliveredAt));

  const latestByFarmer = new Map<string, (typeof delivered)[number]>();
  for (const r of delivered) if (!latestByFarmer.has(r.f.id)) latestByFarmer.set(r.f.id, r);

  const due = [];
  const checked = [];
  for (const { o, f } of latestByFarmer.values()) {
    const herd = await farmerHerd(f.id);
    if (!herd.length) {
      checked.push({ farmerId: f.id, name: f.name, reason: "no_herd" });
      continue;
    }
    const ration = await calculateForHerd(dealerId, herd);
    const items = await db.select().from(orderItems).where(eq(orderItems.orderId, o.id));
    const deliveredKg = items.reduce((s, i) => s + i.qtyBags * i.bagKg, 0);
    const bags = items.reduce((s, i) => s + i.qtyBags, 0);
    const [lastRem] = await db
      .select()
      .from(reminders)
      .where(and(eq(reminders.farmerId, f.id), eq(reminders.type, "reorder"), eq(reminders.status, "sent")))
      .orderBy(desc(reminders.sentAt))
      .limit(1);
    const est = reorderEstimate({
      lastDeliveredAt: o.deliveredAt!,
      deliveredKg,
      dailyUseKg: ration.totalKgPerDay,
      now,
      lastReminderAt: lastRem?.sentAt ?? null,
      optedIn: f.optInReminders,
      optedOut: !!f.optedOutAt,
    });
    checked.push({ farmerId: f.id, name: f.name, daysLeft: est.daysLeft, reason: est.reason });
    if (!est.due) continue;
    const text = templates.reorder({ name: f.name, bags, daysLeft: est.daysLeft ?? 0, dealer: dealer.name });
    const reminderId = await queueReminder(dealerId, f.id, "reorder", text, { orderId: o.id, daysLeft: est.daysLeft });
    due.push({
      reminderId,
      farmerId: f.id,
      name: f.name,
      phone: f.phone,
      conversationId: f.lastConversationId,
      lastOrderCode: o.code,
      bags,
      items: items.map((i) => `${i.qtyBags} x ${i.productName}`),
      daysLeft: est.daysLeft,
      dailyUseKg: ration.totalKgPerDay,
      text,
    });
  }
  return { due, checked, cooldownDays: REORDER_COOLDOWN_DAYS };
}

async function queueReminder(dealerId: string, farmerId: string, type: "reorder" | "credit" | "price_update", text: string, meta: Record<string, unknown>) {
  const [existing] = await db
    .select()
    .from(reminders)
    .where(and(eq(reminders.farmerId, farmerId), eq(reminders.type, type), eq(reminders.status, "queued"), gte(reminders.createdAt, new Date(Date.now() - DAY))))
    .limit(1);
  if (existing) {
    await db.update(reminders).set({ text, meta }).where(eq(reminders.id, existing.id));
    return existing.id;
  }
  const [r] = await db.insert(reminders).values({ dealerId, farmerId, type, text, meta, status: "queued" }).returning();
  return r.id;
}

// ---------------------------------------------------------------- credit
export async function creditDue(dealerId: string, now = new Date()) {
  const dealer = await getDealer(dealerId);
  const minDays = dealer.settings?.creditReminderMinDays ?? 7;
  const balances = await balancesByFarmer(dealerId);
  const list = await db
    .select()
    .from(farmers)
    .where(and(eq(farmers.dealerId, dealerId), eq(farmers.optInReminders, true), isNull(farmers.optedOutAt)));
  const due = [];
  for (const f of list) {
    const balance = balances.get(f.id) ?? 0;
    if (balance <= 0) continue;
    const [lastDebit] = await db
      .select()
      .from(ledgerEntries)
      .where(and(eq(ledgerEntries.farmerId, f.id), eq(ledgerEntries.type, "debit")))
      .orderBy(desc(ledgerEntries.at))
      .limit(1);
    if (lastDebit && now.getTime() - lastDebit.at.getTime() < minDays * DAY) continue; // not overdue yet
    const [lastRem] = await db
      .select()
      .from(reminders)
      .where(and(eq(reminders.farmerId, f.id), eq(reminders.type, "credit"), eq(reminders.status, "sent")))
      .orderBy(desc(reminders.sentAt))
      .limit(1);
    if (lastRem?.sentAt && now.getTime() - lastRem.sentAt.getTime() < 7 * DAY) continue; // max once a week
    const text = templates.credit({ name: f.name, balance, dealer: dealer.name });
    const reminderId = await queueReminder(dealerId, f.id, "credit", text, { balance });
    due.push({ reminderId, farmerId: f.id, name: f.name, phone: f.phone, conversationId: f.lastConversationId, balance, text });
  }
  return { due };
}

// ---------------------------------------------------------------- delivery to a farmer
/** Find (or create) the farmer's Chatwoot conversation and post a message there. */
export async function deliverToFarmer(
  dealerId: string,
  p: { farmerId?: string | null; conversationId?: number | null; text: string; kind: OutboundKind | "agent"; refId?: string | null; dryRun?: boolean },
) {
  const dryRun = config.dryRun || p.dryRun === true;
  let conversationId = p.conversationId ?? null;
  const farmer = p.farmerId ? (await db.select().from(farmers).where(and(eq(farmers.dealerId, dealerId), eq(farmers.id, p.farmerId))).limit(1))[0] : null;
  if (!conversationId && farmer) conversationId = farmer.lastConversationId;

  let result: { ok: boolean; conversationId: number | null; error?: string; dryRun: boolean } = { ok: false, conversationId, dryRun };
  if (dryRun) {
    result = { ok: true, conversationId, dryRun };
  } else if (!config.chatwoot.configured) {
    result = { ok: false, conversationId, error: "Chatwoot not configured", dryRun };
  } else {
    if (!conversationId && farmer) conversationId = await ensureConversation(farmer.phone, farmer.name, farmer.chatwootContactId);
    if (!conversationId) {
      result = { ok: false, conversationId: null, error: "No Chatwoot conversation for this farmer yet", dryRun };
    } else {
      const r = await chatwoot.sendMessage(conversationId, p.text);
      result = { ok: r.ok, conversationId, error: r.error, dryRun };
      if (farmer && r.ok && farmer.lastConversationId !== conversationId) {
        await db.update(farmers).set({ lastConversationId: conversationId }).where(eq(farmers.id, farmer.id));
      }
    }
  }

  // book-keeping for reminders / broadcasts
  if (p.refId && (p.kind === "reorder" || p.kind === "credit")) {
    await db
      .update(reminders)
      .set({ status: result.ok ? "sent" : "failed", sentAt: result.ok ? new Date() : null })
      .where(eq(reminders.id, p.refId));
  }
  if (p.refId && p.kind === "price_update" && farmer) {
    await markBroadcastRecipient(p.refId, farmer.id, result.ok ? "sent" : "failed", result.error);
  }
  return result;
}

async function ensureConversation(phone: string, name: string | null, contactId: number | null): Promise<number | null> {
  const inboxId = config.chatwoot.inboxId;
  if (!inboxId) return null;
  let cid = contactId;
  if (!cid) cid = (await chatwoot.findContactByPhone(phone))?.id ?? null;
  if (cid) {
    const convs = (await chatwoot.contactConversations(cid)).filter((c) => c.inbox_id === inboxId).sort((a, b) => b.last_activity_at - a.last_activity_at);
    if (convs[0]) return convs[0].id;
    const sourceId = await chatwoot.contactInboxSourceId(cid, inboxId);
    if (sourceId) {
      const c = await chatwoot.createConversation({ sourceId, inboxId, contactId: cid, status: "pending" });
      if (c.ok && c.data?.id) return c.data.id;
    }
  }
  return null;
}

// ---------------------------------------------------------------- broadcasts
export async function startBroadcast(dealerId: string, broadcastId: string) {
  const [b] = await db.select().from(broadcasts).where(and(eq(broadcasts.dealerId, dealerId), eq(broadcasts.id, broadcastId))).limit(1);
  if (!b) throw new Error("Broadcast not found");
  if (b.status === "done") throw new Error("Broadcast already finished");
  const audience = await db
    .select({ id: farmers.id })
    .from(farmers)
    .where(and(eq(farmers.dealerId, dealerId), eq(farmers.optInPriceUpdates, true), isNull(farmers.optedOutAt)));
  if (audience.length) {
    await db
      .insert(broadcastRecipients)
      .values(audience.map((a) => ({ broadcastId, farmerId: a.id })))
      .onConflictDoNothing();
  }
  await db.update(broadcasts).set({ status: "sending", startedAt: b.startedAt ?? new Date() }).where(eq(broadcasts.id, broadcastId));
  return { audience: audience.length };
}

export async function stopBroadcast(dealerId: string, broadcastId: string) {
  await db.update(broadcasts).set({ status: "stopped", finishedAt: new Date() }).where(and(eq(broadcasts.dealerId, dealerId), eq(broadcasts.id, broadcastId)));
  await db
    .update(broadcastRecipients)
    .set({ status: "skipped", error: "broadcast stopped" })
    .where(and(eq(broadcastRecipients.broadcastId, broadcastId), inArray(broadcastRecipients.status, ["queued", "leased"])));
}

export async function broadcastNext(dealerId: string, broadcastId: string, size = 10) {
  const [b] = await db.select().from(broadcasts).where(and(eq(broadcasts.dealerId, dealerId), eq(broadcasts.id, broadcastId))).limit(1);
  if (!b || b.status !== "sending") return { status: b?.status ?? "missing", recipients: [] };
  // re-queue leases that never completed
  await db
    .update(broadcastRecipients)
    .set({ status: "queued" })
    .where(and(eq(broadcastRecipients.broadcastId, broadcastId), eq(broadcastRecipients.status, "leased"), lt(broadcastRecipients.updatedAt, new Date(Date.now() - 10 * 60_000))));
  const batch = await db
    .select({ r: broadcastRecipients, f: farmers })
    .from(broadcastRecipients)
    .innerJoin(farmers, eq(farmers.id, broadcastRecipients.farmerId))
    .where(and(eq(broadcastRecipients.broadcastId, broadcastId), eq(broadcastRecipients.status, "queued")))
    .limit(Math.min(Math.max(size, 1), 50));
  if (!batch.length) {
    const [{ n }] = await db
      .select({ n: count() })
      .from(broadcastRecipients)
      .where(and(eq(broadcastRecipients.broadcastId, broadcastId), eq(broadcastRecipients.status, "leased")));
    if (Number(n) === 0) await db.update(broadcasts).set({ status: "done", finishedAt: new Date() }).where(eq(broadcasts.id, broadcastId));
    return { status: Number(n) === 0 ? "done" : "sending", recipients: [] };
  }
  await db
    .update(broadcastRecipients)
    .set({ status: "leased" })
    .where(inArray(broadcastRecipients.id, batch.map((x) => x.r.id)));
  const dealer = await getDealer(dealerId);
  return {
    status: "sending",
    recipients: batch.map(({ f }) => ({
      farmerId: f.id,
      name: f.name,
      conversationId: f.lastConversationId,
      text: templates.priceUpdate({ name: f.name, text: b.text, dealer: dealer.name }),
    })),
  };
}

export async function markBroadcastRecipient(broadcastId: string, farmerId: string, status: "sent" | "failed" | "skipped", error?: string) {
  await db
    .update(broadcastRecipients)
    .set({ status, sentAt: status === "sent" ? new Date() : null, error: error ?? null })
    .where(and(eq(broadcastRecipients.broadcastId, broadcastId), eq(broadcastRecipients.farmerId, farmerId)));
  const field = status === "sent" ? broadcasts.sentCount : broadcasts.skippedCount;
  await db
    .update(broadcasts)
    .set(status === "sent" ? { sentCount: sql`${field} + 1` } : { skippedCount: sql`${field} + 1` })
    .where(eq(broadcasts.id, broadcastId));
}

export async function activeBroadcasts(dealerId: string) {
  return db.select().from(broadcasts).where(and(eq(broadcasts.dealerId, dealerId), eq(broadcasts.status, "sending")));
}

// ---------------------------------------------------------------- stale handoffs
export async function staleHandoffs(dealerId: string, now = new Date()) {
  const dealer = await getDealer(dealerId);
  const timeout = dealer.settings?.humanReplyTimeoutMin ?? 15;
  const open = isOpenNow(dealer.businessHours, now, config.tz);
  const rows = await db
    .select({ h: handoffs, f: farmers })
    .from(handoffs)
    .leftJoin(farmers, eq(farmers.id, handoffs.farmerId))
    .where(and(eq(handoffs.dealerId, dealerId), eq(handoffs.status, "open"), eq(handoffs.dryRun, false), lt(handoffs.createdAt, new Date(now.getTime() - timeout * 60_000))));
  const list = [];
  for (const { h, f } of rows) {
    // double-check with Chatwoot: did an agent reply after the handoff?
    if (config.chatwoot.configured) {
      const msgs = await chatwoot.listMessages(h.chatwootConversationId);
      const human = msgs.find((m) => !m.private && (m.message_type === 1 || m.message_type === "outgoing") && m.sender?.type === "user" && m.created_at * 1000 > h.createdAt.getTime());
      if (human) {
        await db.update(handoffs).set({ status: "replied", firstHumanReplyAt: new Date(human.created_at * 1000) }).where(eq(handoffs.id, h.id));
        continue;
      }
      const conv = await chatwoot.getConversation(h.chatwootConversationId);
      if (conv.ok && conv.data?.status === "resolved") {
        await db.update(handoffs).set({ status: "resolved", resolvedAt: new Date() }).where(eq(handoffs.id, h.id));
        continue;
      }
    }
    const minutes = Math.round((now.getTime() - h.createdAt.getTime()) / 60_000);
    const pingDue = !h.staffPingedAt || now.getTime() - h.staffPingedAt.getTime() > 30 * 60_000;
    list.push({
      handoffId: h.id,
      conversationId: h.chatwootConversationId,
      farmerId: h.farmerId,
      farmer: f?.name ?? f?.phone ?? "Farmer",
      phone: f?.phone ?? null,
      reason: h.reason,
      minutes,
      pingDue,
      staffText: templates.staffStaleHandoff({ farmer: f?.name ?? f?.phone ?? "Farmer", minutes, reason: h.reason, link: chatwoot.conversationUrl(h.chatwootConversationId) ?? undefined }),
      afterHoursNoticeDue: !open && !h.afterHoursNoticeAt,
      farmerText: templates.afterHours({ openingText: openingText(dealer.businessHours, now, config.tz) }),
    });
  }
  return { isOpenNow: open, timeoutMin: timeout, staffNumbers: config.outbound.staffNumbers, handoffs: list };
}

export async function ackHandoff(handoffId: string, p: { pinged?: boolean; afterHoursNotice?: boolean }) {
  const set: Partial<typeof handoffs.$inferInsert> = {};
  if (p.pinged) set.staffPingedAt = new Date();
  if (p.afterHoursNotice) set.afterHoursNoticeAt = new Date();
  if (Object.keys(set).length) await db.update(handoffs).set(set).where(eq(handoffs.id, handoffId));
}

// ---------------------------------------------------------------- daily summary
export async function dailySummary(dealerId: string, now = new Date()) {
  const dealer = await getDealer(dealerId);
  const start = startOfZonedDay(now, config.tz);
  const todays = await db
    .select({ o: orders, bags: sql<number>`(select coalesce(sum(qty_bags),0) from order_items oi where oi.order_id = "orders"."id")::int` })
    .from(orders)
    .where(and(eq(orders.dealerId, dealerId), gte(orders.confirmedAt, start)));
  const revenue = todays.reduce((s, r) => s + (r.o.status === "cancelled" ? 0 : r.o.total), 0);
  const bags = todays.reduce((s, r) => s + (r.o.status === "cancelled" ? 0 : Number(r.bags)), 0);
  const [pending] = await db
    .select({ n: count(), amount: sql<number>`coalesce(sum(${payments.amount}),0)::int` })
    .from(payments)
    .where(and(eq(payments.dealerId, dealerId), eq(payments.status, "claimed")));
  const chats = await db
    .select({ handoff: aiInteractions.handoff, n: count() })
    .from(aiInteractions)
    .where(and(eq(aiInteractions.dealerId, dealerId), gte(aiInteractions.at, start), eq(aiInteractions.dryRun, false)))
    .groupBy(aiInteractions.handoff);
  const ai = Number(chats.find((c) => !c.handoff)?.n ?? 0);
  const human = Number(chats.find((c) => c.handoff)?.n ?? 0);
  const intents = await db
    .select({ intent: aiInteractions.intent, n: count() })
    .from(aiInteractions)
    .where(and(eq(aiInteractions.dealerId, dealerId), gte(aiInteractions.at, start)))
    .groupBy(aiInteractions.intent)
    .orderBy(desc(count()))
    .limit(3);
  const topQueries = await db
    .select({ q: searchLogs.query, n: count() })
    .from(searchLogs)
    .where(and(eq(searchLogs.dealerId, dealerId), gte(searchLogs.at, start)))
    .groupBy(searchLogs.query)
    .orderBy(desc(count()))
    .limit(3);
  const lowStock = await db
    .select({ name: products.name, stock: products.stockBags })
    .from(products)
    .where(and(eq(products.dealerId, dealerId), eq(products.active, true), lt(products.stockBags, 20)));

  const lines = [
    `📊 ${dealer.name}: aaj ka khulasa`,
    `Orders: ${todays.filter((r) => r.o.status !== "cancelled").length} · ${bags} bori · ${rs(revenue)}`,
    `Pending payments: ${Number(pending?.n ?? 0)} (${rs(Number(pending?.amount ?? 0))})`,
    `Chats: AI ${ai} · Human ${human}`,
  ];
  if (intents.length) lines.push(`Top: ${intents.map((i) => `${i.intent ?? "other"} (${i.n})`).join(", ")}`);
  if (topQueries.length) lines.push(`Sawal: ${topQueries.map((q) => `"${q.q.slice(0, 30)}"`).join(", ")}`);
  if (lowStock.length) lines.push(`Kam stock: ${lowStock.map((p) => `${p.name} (${p.stock})`).join(", ")}`);
  return {
    text: lines.join("\n"),
    ownerNumber: config.outbound.ownerNumber || dealer.whatsappNumber || null,
    stats: { orders: todays.length, bags, revenue, pendingPayments: Number(pending?.n ?? 0), aiChats: ai, humanChats: human },
  };
}

export { farmers as _farmers };
