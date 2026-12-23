/** Data + actions behind the scheduled n8n workflows (plan Section 8). */
import { isOpenNow, openingText, startOfZonedDay } from "@shared/hours";
import { rs } from "@shared/labels";
import type { OutboundKind } from "@shared/outbound-core";
import { REORDER_COOLDOWN_DAYS, REORDER_LOOKBACK_DAYS, reorderEstimate } from "@shared/reorder";
import { templates } from "@shared/templates";
import {
  AiInteractionModel,
  BroadcastModel,
  BroadcastRecipientModel,
  FarmerModel,
  HandoffModel,
  LedgerEntryModel,
  OrderModel,
  PaymentModel,
  ProductModel,
  ReminderModel,
  SearchLogModel,
  type Broadcast,
  type Farmer,
  type Handoff,
  type LedgerEntry,
  type Order,
  type Reminder,
} from "../db/models";
import { chatwoot } from "../lib/chatwoot";
import { config } from "../lib/config";
import { waha } from "../lib/waha";
import { HttpError } from "../routes/http";
import { getDealer } from "./dealers";
import { paymentsDue } from "./dues";
import { recordOutbound } from "./outbound";
import { calculateForHerd, farmerHerd } from "./ration";

const DAY = 86_400_000;

async function lastSentReminder(farmerId: string, type: Reminder["type"]) {
  return ReminderModel.findOne({ farmerId, type, status: "sent" }).sort({ sentAt: -1 }).lean<Reminder>();
}

// ---------------------------------------------------------------- reorder
export async function reorderDue(dealerId: string, now = new Date()) {
  const dealer = await getDealer(dealerId);
  const since = new Date(now.getTime() - REORDER_LOOKBACK_DAYS * DAY);
  const delivered = await OrderModel.find({ dealerId, status: "delivered", deliveredAt: { $gte: since } }).sort({ deliveredAt: -1 }).lean<Order[]>();

  const latestByFarmer = new Map<string, Order>();
  for (const o of delivered) if (!latestByFarmer.has(o.farmerId)) latestByFarmer.set(o.farmerId, o);
  const farmers = await FarmerModel.find({ _id: { $in: [...latestByFarmer.keys()] } }).lean<Farmer[]>();

  const due = [];
  const checked = [];
  for (const f of farmers) {
    const o = latestByFarmer.get(f.id)!;
    const herd = await farmerHerd(f.id);
    if (!herd.length) {
      checked.push({ farmerId: f.id, name: f.name, reason: "no_herd" });
      continue;
    }
    const ration = await calculateForHerd(dealerId, herd);
    const deliveredKg = o.items.reduce((s, i) => s + i.qtyBags * i.bagKg, 0);
    const bags = o.items.reduce((s, i) => s + i.qtyBags, 0);
    const lastRem = await lastSentReminder(f.id, "reorder");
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
      items: o.items.map((i) => `${i.qtyBags} x ${i.productName}`),
      daysLeft: est.daysLeft,
      dailyUseKg: ration.totalKgPerDay,
      text,
    });
  }
  return { due, checked, cooldownDays: REORDER_COOLDOWN_DAYS };
}

async function queueReminder(dealerId: string, farmerId: string, type: Reminder["type"], text: string, meta: Record<string, unknown>) {
  const existing = await ReminderModel.findOne({ farmerId, type, status: "queued", createdAt: { $gte: new Date(Date.now() - DAY) } }).lean<Reminder>();
  if (existing) {
    await ReminderModel.updateOne({ _id: existing.id }, { $set: { text, meta } });
    return existing.id;
  }
  const r = await ReminderModel.create({ dealerId, farmerId, type, text, meta, status: "queued" });
  return r.id as string;
}

// ---------------------------------------------------------------- credit
export async function creditDue(dealerId: string, now = new Date()) {
  const dealer = await getDealer(dealerId);
  const minDays = dealer.settings?.creditReminderMinDays ?? 7;
  const dues = await paymentsDue(dealerId);
  const list = await FarmerModel.find({ dealerId, optInReminders: true, optedOutAt: null }).lean<Farmer[]>();
  const due = [];
  for (const f of list) {
    const owed = dues.get(f.id);
    if (!owed) continue;
    const balance = owed.amount;
    const lastDebit = await LedgerEntryModel.findOne({ farmerId: f.id, type: "debit" }).sort({ at: -1 }).lean<LedgerEntry>();
    if (lastDebit && now.getTime() - new Date(lastDebit.at).getTime() < minDays * DAY) continue; // not overdue yet
    const lastRem = await lastSentReminder(f.id, "credit");
    if (lastRem?.sentAt && now.getTime() - new Date(lastRem.sentAt).getTime() < 7 * DAY) continue; // max once a week
    const text = templates.credit({ name: f.name, balance, orders: owed.orders, dealer: dealer.name });
    const reminderId = await queueReminder(dealerId, f.id, "credit", text, { balance });
    due.push({ reminderId, farmerId: f.id, name: f.name, phone: f.phone, conversationId: f.lastConversationId, balance, text });
  }
  return { due };
}

// ---------------------------------------------------------------- sent by staff
const REFUSED = {
  not_opted_in: "This farmer has not agreed to reminders. Ask them first, then tick the reminders box in their profile.",
  opted_out: "This farmer wrote STOP, so reminders are off for them.",
  never_messaged: "This farmer has never messaged the shop on WhatsApp, so a reminder cannot be sent.",
  cap_reached: "The daily message limit is reached. Try again tomorrow.",
  farmer_not_found: "Farmer not found",
} as const;

/** The reorder text with the days left when we can work them out, a general one otherwise. */
async function reorderText(dealerId: string, f: Farmer, dealer: string) {
  const since = new Date(Date.now() - REORDER_LOOKBACK_DAYS * DAY);
  const o = await OrderModel.findOne({ dealerId, farmerId: f.id, status: "delivered", deliveredAt: { $gte: since } }).sort({ deliveredAt: -1 }).lean<Order>();
  const herd = o ? await farmerHerd(f.id) : [];
  if (o && herd.length) {
    const { daysLeft } = reorderEstimate({
      lastDeliveredAt: o.deliveredAt!,
      deliveredKg: o.items.reduce((s, i) => s + i.qtyBags * i.bagKg, 0),
      dailyUseKg: (await calculateForHerd(dealerId, herd)).totalKgPerDay,
      now: new Date(),
      optedIn: true,
    });
    if (daysLeft !== null) return templates.reorder({ name: f.name, bags: o.items.reduce((s, i) => s + i.qtyBags, 0), daysLeft, dealer });
  }
  return templates.reorderGeneral({ name: f.name, dealer });
}

/**
 * One reminder now, from the dashboard. Same gate as the automatic ones (opt-in, STOP, messaged before, daily cap);
 * the "is it due" check and the 5/7-day wait are left to the person who presses the button.
 */
export async function sendReminderNow(dealerId: string, farmerId: string, type: "reorder" | "credit") {
  const f = await FarmerModel.findOne({ _id: farmerId, dealerId }).lean<Farmer>();
  if (!f) throw new HttpError(404, REFUSED.farmer_not_found);
  const dealer = (await getDealer(dealerId)).name;
  let text: string;
  if (type === "credit") {
    const owed = (await paymentsDue(dealerId)).get(f.id);
    if (!owed) throw new HttpError(409, "This farmer has no payment due.");
    text = templates.credit({ name: f.name, balance: owed.amount, orders: owed.orders, dealer });
  } else {
    text = await reorderText(dealerId, f, dealer);
  }
  // Chatwoot accepts a message even while WhatsApp is disconnected, which would show as sent
  if (!config.dryRun && (await waha.sessionStatus()).status !== "WORKING") {
    throw new HttpError(503, "WhatsApp is not connected. Connect it under Settings > WhatsApp, then try again.");
  }
  const gate = await recordOutbound(dealerId, { farmerId: f.id, kind: type, text });
  if (!gate.ok) throw new HttpError(gate.status, REFUSED[gate.reason]);
  const sentText = gate.text ?? text;
  const reminderId = await queueReminder(dealerId, f.id, type, sentText, { by: "staff" });
  const r = await deliverToFarmer(dealerId, { farmerId: f.id, kind: type, refId: reminderId, text: sentText });
  if (!r.ok) throw new HttpError(502, `The reminder could not be sent: ${r.error ?? "unknown error"}`);
  return { ok: true, reminderId, text: sentText };
}

// ---------------------------------------------------------------- delivery to a farmer
/** Find (or create) the farmer's Chatwoot conversation and post a message there. */
export async function deliverToFarmer(
  dealerId: string,
  p: { farmerId?: string | null; conversationId?: number | null; text: string; kind: OutboundKind | "agent"; refId?: string | null; dryRun?: boolean },
) {
  const dryRun = config.dryRun || p.dryRun === true;
  let conversationId = p.conversationId ?? null;
  const farmer = p.farmerId ? await FarmerModel.findOne({ _id: p.farmerId, dealerId }).lean<Farmer>() : null;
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
        await FarmerModel.updateOne({ _id: farmer.id }, { $set: { lastConversationId: conversationId } });
      }
    }
  }

  // book-keeping for reminders / broadcasts
  if (p.refId && (p.kind === "reorder" || p.kind === "credit")) {
    await ReminderModel.updateOne({ _id: p.refId }, { $set: { status: result.ok ? "sent" : "failed", sentAt: result.ok ? new Date() : null } });
  }
  if (p.refId && p.kind === "price_update" && farmer) {
    await markBroadcastRecipient(p.refId, farmer.id, result.ok ? "sent" : "failed", result.error);
  }
  return result;
}

async function ensureConversation(phone: string, _name: string | null, contactId: number | null): Promise<number | null> {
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
  const b = await BroadcastModel.findOne({ _id: broadcastId, dealerId }).lean<Broadcast>();
  if (!b) throw new Error("Broadcast not found");
  if (b.status === "done") throw new Error("Broadcast already finished");
  const audience = await FarmerModel.find({ dealerId, optInPriceUpdates: true, optedOutAt: null }, { _id: 1 }).lean();
  if (audience.length) {
    // upsert per farmer: re-starting a stopped broadcast never duplicates recipients
    await BroadcastRecipientModel.bulkWrite(
      audience.map((a) => ({ updateOne: { filter: { broadcastId, farmerId: a._id }, update: { $setOnInsert: { broadcastId, farmerId: a._id, status: "queued" } }, upsert: true } })),
    );
  }
  await BroadcastModel.updateOne({ _id: broadcastId }, { $set: { status: "sending", startedAt: b.startedAt ?? new Date() } });
  return { audience: audience.length };
}

export async function stopBroadcast(dealerId: string, broadcastId: string) {
  await BroadcastModel.updateOne({ _id: broadcastId, dealerId }, { $set: { status: "stopped", finishedAt: new Date() } });
  await BroadcastRecipientModel.updateMany({ broadcastId, status: { $in: ["queued", "leased"] } }, { $set: { status: "skipped", error: "broadcast stopped" } });
}

export async function broadcastNext(dealerId: string, broadcastId: string, size = 10) {
  const b = await BroadcastModel.findOne({ _id: broadcastId, dealerId }).lean<Broadcast>();
  if (!b || b.status !== "sending") return { status: b?.status ?? "missing", recipients: [] };
  // re-queue leases that never completed
  await BroadcastRecipientModel.updateMany({ broadcastId, status: "leased", updatedAt: { $lt: new Date(Date.now() - 10 * 60_000) } }, { $set: { status: "queued" } });
  const batch = await BroadcastRecipientModel.find({ broadcastId, status: "queued" }).limit(Math.min(Math.max(size, 1), 50)).lean();
  if (!batch.length) {
    const leased = await BroadcastRecipientModel.countDocuments({ broadcastId, status: "leased" });
    if (leased === 0) await BroadcastModel.updateOne({ _id: broadcastId }, { $set: { status: "done", finishedAt: new Date() } });
    return { status: leased === 0 ? "done" : "sending", recipients: [] };
  }
  await BroadcastRecipientModel.updateMany({ _id: { $in: batch.map((x) => x._id) } }, { $set: { status: "leased" } });
  const [dealer, farmers] = await Promise.all([getDealer(dealerId), FarmerModel.find({ _id: { $in: batch.map((x) => x.farmerId) } }).lean<Farmer[]>()]);
  return {
    status: "sending",
    recipients: farmers.map((f) => ({
      farmerId: f.id,
      name: f.name,
      conversationId: f.lastConversationId,
      text: templates.priceUpdate({ name: f.name, text: b.text, dealer: dealer.name }),
    })),
  };
}

export async function markBroadcastRecipient(broadcastId: string, farmerId: string, status: "sent" | "failed" | "skipped", error?: string) {
  await BroadcastRecipientModel.updateOne({ broadcastId, farmerId }, { $set: { status, sentAt: status === "sent" ? new Date() : null, error: error ?? null } });
  await BroadcastModel.updateOne({ _id: broadcastId }, { $inc: status === "sent" ? { sentCount: 1 } : { skippedCount: 1 } });
}

export async function activeBroadcasts(dealerId: string) {
  return BroadcastModel.find({ dealerId, status: "sending" }).lean<Broadcast[]>();
}

// ---------------------------------------------------------------- stale handoffs
export async function staleHandoffs(dealerId: string, now = new Date()) {
  const dealer = await getDealer(dealerId);
  const timeout = dealer.settings?.humanReplyTimeoutMin ?? 15;
  const open = isOpenNow(dealer.businessHours, now, config.tz);
  const rows = await HandoffModel.find({ dealerId, status: "open", dryRun: false, createdAt: { $lt: new Date(now.getTime() - timeout * 60_000) } }).lean<Handoff[]>();
  const farmers = await FarmerModel.find({ _id: { $in: rows.map((h) => h.farmerId).filter(Boolean) } }).lean<Farmer[]>();
  const fBy = new Map(farmers.map((f) => [f.id, f]));
  const list = [];
  for (const h of rows) {
    const f = h.farmerId ? fBy.get(h.farmerId) : undefined;
    const createdAt = new Date(h.createdAt).getTime();
    // double-check with Chatwoot: did an agent reply after the handoff?
    if (config.chatwoot.configured) {
      const msgs = await chatwoot.listMessages(h.chatwootConversationId);
      const human = msgs.find((m) => !m.private && (m.message_type === 1 || m.message_type === "outgoing") && m.sender?.type === "user" && m.created_at * 1000 > createdAt);
      if (human) {
        await HandoffModel.updateOne({ _id: h.id }, { $set: { status: "replied", firstHumanReplyAt: new Date(human.created_at * 1000) } });
        continue;
      }
      const conv = await chatwoot.getConversation(h.chatwootConversationId);
      if (conv.ok && conv.data?.status === "resolved") {
        await HandoffModel.updateOne({ _id: h.id }, { $set: { status: "resolved", resolvedAt: new Date() } });
        continue;
      }
    }
    const minutes = Math.round((now.getTime() - createdAt) / 60_000);
    const pingDue = !h.staffPingedAt || now.getTime() - new Date(h.staffPingedAt).getTime() > 30 * 60_000;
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
  const set: Partial<Handoff> = {};
  if (p.pinged) set.staffPingedAt = new Date();
  if (p.afterHoursNotice) set.afterHoursNoticeAt = new Date();
  if (Object.keys(set).length) await HandoffModel.updateOne({ _id: handoffId }, { $set: set });
}

// ---------------------------------------------------------------- daily summary
async function countBy<T extends { _id: unknown; n: number }>(model: typeof AiInteractionModel | typeof SearchLogModel, match: Record<string, unknown>, field: string, limit?: number) {
  const pipeline: Record<string, unknown>[] = [{ $match: match }, { $group: { _id: `$${field}`, n: { $sum: 1 } } }, { $sort: { n: -1 } }];
  if (limit) pipeline.push({ $limit: limit });
  return (model as typeof AiInteractionModel).aggregate<T>(pipeline as never);
}

export async function dailySummary(dealerId: string, now = new Date()) {
  const dealer = await getDealer(dealerId);
  const start = startOfZonedDay(now, config.tz);
  const todays = await OrderModel.find({ dealerId, confirmedAt: { $gte: start } }).lean<Order[]>();
  const live = todays.filter((o) => o.status !== "cancelled");
  const revenue = live.reduce((s, o) => s + o.total, 0);
  const bags = live.reduce((s, o) => s + o.items.reduce((t, i) => t + i.qtyBags, 0), 0);
  const [pending] = await PaymentModel.aggregate<{ n: number; amount: number }>([
    { $match: { dealerId, status: "claimed" } },
    { $group: { _id: null, n: { $sum: 1 }, amount: { $sum: "$amount" } } },
  ]);
  const chats = await countBy<{ _id: boolean; n: number }>(AiInteractionModel, { dealerId, at: { $gte: start }, dryRun: false }, "handoff");
  const ai = chats.find((c) => !c._id)?.n ?? 0;
  const human = chats.find((c) => c._id)?.n ?? 0;
  const intents = await countBy<{ _id: string | null; n: number }>(AiInteractionModel, { dealerId, at: { $gte: start } }, "intent", 3);
  const topQueries = await countBy<{ _id: string; n: number }>(SearchLogModel, { dealerId, at: { $gte: start } }, "query", 3);
  const lowStock = await ProductModel.find({ dealerId, active: true, stockBags: { $lt: 20 } }, { name: 1, stockBags: 1 }).lean();

  const lines = [
    `📊 ${dealer.name}: aaj ka khulasa`,
    `Orders: ${live.length} · ${bags} bori · ${rs(revenue)}`,
    `Pending payments: ${pending?.n ?? 0} (${rs(pending?.amount ?? 0)})`,
    `Chats: AI ${ai} · Human ${human}`,
  ];
  if (intents.length) lines.push(`Top: ${intents.map((i) => `${i._id ?? "other"} (${i.n})`).join(", ")}`);
  if (topQueries.length) lines.push(`Sawal: ${topQueries.map((q) => `"${q._id.slice(0, 30)}"`).join(", ")}`);
  if (lowStock.length) lines.push(`Kam stock: ${lowStock.map((p) => `${p.name} (${p.stockBags})`).join(", ")}`);
  return {
    text: lines.join("\n"),
    ownerNumber: config.outbound.ownerNumber || dealer.whatsappNumber || null,
    stats: { orders: todays.length, bags, revenue, pendingPayments: pending?.n ?? 0, aiChats: ai, humanChats: human },
  };
}
