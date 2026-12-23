import { escapeRegex } from "@shared/text";
import { normalizePhone, toWhatsAppChatId } from "@shared/phone";
import type { Language, Species, Stage } from "@shared/types";
import { AreaModel, FarmerModel, HerdModel, OrderModel, PaymentModel, type Area, type Farmer, type Herd, type Order } from "../db/models";
import { config } from "../lib/config";
import { balancesByFarmer, farmerBalance, lastPayment } from "./ledger";

export async function getFarmer(dealerId: string, farmerId: string): Promise<Farmer | null> {
  return FarmerModel.findOne({ _id: farmerId, dealerId }).lean<Farmer>();
}

export async function findFarmerByPhone(dealerId: string, phone: string): Promise<Farmer | null> {
  const e164 = normalizePhone(phone);
  if (!e164) return null;
  return FarmerModel.findOne({ dealerId, phone: e164 }).lean<Farmer>();
}

/** Create the farmer on first contact (idempotent: the unique (dealerId, phone) index makes the upsert safe). */
export async function upsertFarmerFromContact(
  dealerId: string,
  p: { phone: string; contactName?: string | null; chatwootContactId?: number | null; conversationId?: number | null },
): Promise<{ farmer: Farmer; isNew: boolean }> {
  const e164 = normalizePhone(p.phone);
  if (!e164) throw new Error(`invalid phone: ${p.phone}`);
  const existing = await findFarmerByPhone(dealerId, e164);
  const now = new Date();
  if (existing) {
    const f = await FarmerModel.findByIdAndUpdate(
      existing.id,
      {
        $set: {
          lastMessageAt: now,
          chatwootContactId: p.chatwootContactId ?? existing.chatwootContactId,
          lastConversationId: p.conversationId ?? existing.lastConversationId,
          whatsappChatId: existing.whatsappChatId ?? toWhatsAppChatId(e164),
        },
      },
      { returnDocument: "after" },
    ).lean<Farmer>();
    return { farmer: f!, isNew: false };
  }
  const name = p.contactName && !/^\+?\d[\d\s]+$/.test(p.contactName) ? p.contactName.slice(0, 80) : null;
  try {
    const f = await FarmerModel.create({
      dealerId,
      phone: e164,
      whatsappChatId: toWhatsAppChatId(e164),
      name,
      chatwootContactId: p.chatwootContactId ?? null,
      lastConversationId: p.conversationId ?? null,
      lastMessageAt: now,
    });
    return { farmer: f.toObject() as unknown as Farmer, isNew: true };
  } catch (err) {
    // a parallel message created the farmer first
    if ((err as { code?: number }).code !== 11000) throw err;
    const f = await FarmerModel.findOneAndUpdate({ dealerId, phone: e164 }, { $set: { lastMessageAt: now } }, { returnDocument: "after" }).lean<Farmer>();
    return { farmer: f!, isNew: false };
  }
}

export interface HerdInput {
  species: Species;
  stage: Stage;
  count: number;
  avgMilkLitres?: number | null;
}

/** Replace herd lines that share species+stage; keep the others. */
export async function upsertHerd(farmerId: string, lines: HerdInput[]) {
  for (const l of lines) {
    await HerdModel.deleteMany({ farmerId, species: l.species, stage: l.stage });
    if (l.count > 0) await HerdModel.create({ farmerId, species: l.species, stage: l.stage, count: l.count, avgMilkLitres: l.avgMilkLitres ?? null });
  }
}

export async function updateFarmer(
  dealerId: string,
  farmerId: string,
  patch: {
    /** E.164, checked by the caller; only the dashboard may change it */
    phone?: string;
    name?: string | null;
    village?: string | null;
    areaId?: string | null;
    areaName?: string | null;
    language?: Language;
    optInReminders?: boolean;
    optInPriceUpdates?: boolean;
    creditLimit?: number;
    notes?: string | null;
    herd?: HerdInput[];
  },
) {
  const set: Partial<Farmer> = {};
  if (patch.phone !== undefined && !(await FarmerModel.exists({ _id: farmerId, dealerId, phone: patch.phone }))) {
    // the old chat belongs to the old number: forget it, so nothing about this farmer goes there any more
    Object.assign(set, { phone: patch.phone, whatsappChatId: toWhatsAppChatId(patch.phone), chatwootContactId: null, lastConversationId: null });
  }
  if (patch.name !== undefined) set.name = patch.name;
  if (patch.village !== undefined) set.village = patch.village;
  if (patch.language !== undefined) set.language = patch.language;
  if (patch.creditLimit !== undefined) set.creditLimit = patch.creditLimit;
  if (patch.notes !== undefined) set.notes = patch.notes;
  if (patch.optInReminders !== undefined) {
    set.optInReminders = patch.optInReminders;
    if (patch.optInReminders) set.optedOutAt = null;
  }
  if (patch.optInPriceUpdates !== undefined) {
    set.optInPriceUpdates = patch.optInPriceUpdates;
    if (patch.optInPriceUpdates) set.optedOutAt = null;
  }
  if (patch.areaId !== undefined) set.areaId = patch.areaId;
  else if (patch.areaName) {
    const a = await findArea(dealerId, patch.areaName);
    if (a) set.areaId = a.id;
  }
  if (Object.keys(set).length) await FarmerModel.updateOne({ _id: farmerId, dealerId }, { $set: set });
  if (set.phone) {
    const old = { dealerId, farmerId, chatwootConversationId: { $ne: null } };
    await Promise.all([OrderModel.updateMany(old, { $set: { chatwootConversationId: null } }), PaymentModel.updateMany(old, { $set: { chatwootConversationId: null } })]);
  }
  if (patch.herd?.length) await upsertHerd(farmerId, patch.herd);
  return getFarmer(dealerId, farmerId);
}

export async function optOut(dealerId: string, farmerId: string) {
  await FarmerModel.updateOne({ _id: farmerId, dealerId }, { $set: { optedOutAt: new Date(), optInReminders: false, optInPriceUpdates: false } });
}

export async function optIn(dealerId: string, farmerId: string) {
  await FarmerModel.updateOne({ _id: farmerId, dealerId }, { $set: { optedOutAt: null, optInReminders: true } });
}

export async function findArea(dealerId: string, nameOrId: string): Promise<Area | null> {
  const list = await AreaModel.find({ dealerId }).lean<Area[]>();
  const n = nameOrId.toLowerCase().replace(/[^a-z0-9؀-ۿ]+/g, "");
  return (
    list.find((a) => a.id === nameOrId) ??
    list.find((a) => a.name.toLowerCase().replace(/[^a-z0-9]+/g, "") === n) ??
    list.find((a) => a.nameUr && a.nameUr.replace(/\s+/g, "") === nameOrId.replace(/\s+/g, "")) ??
    list.find((a) => {
      const an = a.name.toLowerCase().replace(/[^a-z0-9]+/g, "");
      return n.length >= 3 && (an.includes(n) || n.includes(an));
    }) ??
    null
  );
}

export function orderLine(i: { qtyBags: number; productName: string }) {
  return `${i.qtyBags} x ${i.productName}`;
}

export async function farmerProfile(dealerId: string, farmerId: string) {
  const f = await getFarmer(dealerId, farmerId);
  if (!f) return null;
  const herd = await HerdModel.find({ farmerId }).sort({ species: 1 }).lean<Herd[]>();
  const area = f.areaId ? await AreaModel.findById(f.areaId).lean<Area>() : null;
  const openOrders = await OrderModel.find({ dealerId, farmerId, status: { $in: ["draft", "confirmed", "dispatched"] } })
    .sort({ createdAt: -1 })
    .limit(5)
    .lean<Order[]>();
  const balance = await farmerBalance(dealerId, farmerId);
  const lp = await lastPayment(dealerId, farmerId);
  return {
    farmerId: f.id,
    phone: f.phone,
    name: f.name,
    village: f.village,
    area: area ? { id: area.id, name: area.name } : null,
    language: f.language,
    herd: herd.map((h) => ({ species: h.species, stage: h.stage, count: h.count, avgMilkLitres: h.avgMilkLitres })),
    herdKnown: herd.length > 0,
    openOrders: openOrders.map((o) => ({
      orderId: o.id,
      code: o.code,
      status: o.status,
      total: o.total,
      paymentMethod: o.paymentMethod,
      paymentStatus: o.paymentStatus,
      deliveryDate: o.deliveryDate,
      items: o.items.map(orderLine),
      trackUrl: config.appUrlIsPublic ? `${config.appUrl}/track/${o.publicToken}` : null,
    })),
    balance,
    creditLimit: f.creditLimit,
    lastPayment: lp ? { amount: lp.amount, at: lp.verifiedAt, method: lp.method } : null,
    optInReminders: f.optInReminders,
    optInPriceUpdates: f.optInPriceUpdates,
    optedOut: !!f.optedOutAt,
    isNew: !f.name && herd.length === 0,
  };
}

export async function listFarmers(
  dealerId: string,
  filters: { q?: string; areaId?: string; optIn?: "reminders" | "price" | "none"; balance?: "owing" | "clear" } = {},
) {
  const where: Record<string, unknown> = { dealerId };
  if (filters.q) {
    const rx = new RegExp(escapeRegex(filters.q), "i");
    where.$or = [{ name: rx }, { phone: rx }, { village: rx }];
  }
  if (filters.areaId) where.areaId = filters.areaId;
  if (filters.optIn === "reminders") where.optInReminders = true;
  if (filters.optIn === "price") where.optInPriceUpdates = true;
  if (filters.optIn === "none") Object.assign(where, { optInReminders: false, optInPriceUpdates: false });

  const [rows, areas, herdCounts, balances] = await Promise.all([
    FarmerModel.find(where).sort({ lastMessageAt: -1, name: 1 }).lean<Farmer[]>(),
    AreaModel.find({ dealerId }).lean<Area[]>(),
    HerdModel.aggregate<{ _id: string; n: number }>([{ $group: { _id: "$farmerId", n: { $sum: "$count" } } }]),
    balancesByFarmer(dealerId),
  ]);
  const areaName = new Map(areas.map((a) => [a.id, a.name]));
  const herdBy = new Map(herdCounts.map((h) => [h._id, h.n]));
  let list = rows.map((f) => ({ ...f, areaName: (f.areaId && areaName.get(f.areaId)) || null, herdCount: herdBy.get(f.id) ?? 0, balance: balances.get(f.id) ?? 0 }));
  if (filters.balance === "owing") list = list.filter((f) => f.balance > 0);
  if (filters.balance === "clear") list = list.filter((f) => f.balance <= 0);
  return list;
}

export async function createFarmer(dealerId: string, p: { phone: string; name?: string | null; village?: string | null; areaId?: string | null; creditLimit?: number }) {
  const e164 = normalizePhone(p.phone);
  if (!e164) throw new Error("Invalid phone number");
  const f = await FarmerModel.create({
    dealerId,
    phone: e164,
    whatsappChatId: toWhatsAppChatId(e164),
    name: p.name ?? null,
    village: p.village ?? null,
    areaId: p.areaId ?? null,
    creditLimit: p.creditLimit ?? 0,
  });
  return f.toObject() as unknown as Farmer;
}

/** Remove a farmer and everything that belongs only to them (Postgres used ON DELETE CASCADE). */
export async function deleteFarmers(filter: Record<string, unknown>) {
  const { AiInteractionModel, BroadcastRecipientModel, HandoffModel, LedgerEntryModel, OutboundLogModel, ReminderModel } = await import("../db/models");
  const ids = (await FarmerModel.find(filter, { _id: 1 }).lean()).map((f) => f._id);
  if (!ids.length) return 0;
  const farmerId = { $in: ids };
  await Promise.all([
    HerdModel.deleteMany({ farmerId }),
    OrderModel.deleteMany({ farmerId }),
    PaymentModel.deleteMany({ farmerId }),
    LedgerEntryModel.deleteMany({ farmerId }),
    ReminderModel.deleteMany({ farmerId }),
    BroadcastRecipientModel.deleteMany({ farmerId }),
    OutboundLogModel.deleteMany({ farmerId }),
    AiInteractionModel.updateMany({ farmerId }, { $set: { farmerId: null } }),
    HandoffModel.updateMany({ farmerId }, { $set: { farmerId: null } }),
  ]);
  await FarmerModel.deleteMany({ _id: farmerId });
  return ids.length;
}
