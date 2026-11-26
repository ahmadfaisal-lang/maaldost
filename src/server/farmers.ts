import { and, asc, desc, eq, ilike, inArray, or, sql } from "drizzle-orm";
import { db } from "@/db";
import { areas, farmers, herds, orderItems, orders, type Farmer, type Language, type Species, type Stage } from "@/db/schema";
import { normalizePhone, toWhatsAppChatId } from "@/lib/phone";
import { balancesByFarmer, farmerBalance, lastPayment } from "./ledger";
import { config } from "@/lib/config";

export async function getFarmer(dealerId: string, farmerId: string): Promise<Farmer | null> {
  const [f] = await db.select().from(farmers).where(and(eq(farmers.dealerId, dealerId), eq(farmers.id, farmerId))).limit(1);
  return f ?? null;
}

export async function findFarmerByPhone(dealerId: string, phone: string): Promise<Farmer | null> {
  const e164 = normalizePhone(phone);
  if (!e164) return null;
  const [f] = await db.select().from(farmers).where(and(eq(farmers.dealerId, dealerId), eq(farmers.phone, e164))).limit(1);
  return f ?? null;
}

/** Create the farmer on first contact (idempotent). */
export async function upsertFarmerFromContact(
  dealerId: string,
  p: { phone: string; contactName?: string | null; chatwootContactId?: number | null; conversationId?: number | null },
): Promise<{ farmer: Farmer; isNew: boolean }> {
  const e164 = normalizePhone(p.phone);
  if (!e164) throw new Error(`invalid phone: ${p.phone}`);
  const existing = await findFarmerByPhone(dealerId, e164);
  const now = new Date();
  if (existing) {
    const [f] = await db
      .update(farmers)
      .set({
        lastMessageAt: now,
        chatwootContactId: p.chatwootContactId ?? existing.chatwootContactId,
        lastConversationId: p.conversationId ?? existing.lastConversationId,
        whatsappChatId: existing.whatsappChatId ?? toWhatsAppChatId(e164),
      })
      .where(eq(farmers.id, existing.id))
      .returning();
    return { farmer: f, isNew: false };
  }
  const name = p.contactName && !/^\+?\d[\d\s]+$/.test(p.contactName) ? p.contactName.slice(0, 80) : null;
  const [f] = await db
    .insert(farmers)
    .values({
      dealerId,
      phone: e164,
      whatsappChatId: toWhatsAppChatId(e164),
      name,
      chatwootContactId: p.chatwootContactId ?? null,
      lastConversationId: p.conversationId ?? null,
      lastMessageAt: now,
    })
    .onConflictDoUpdate({ target: [farmers.dealerId, farmers.phone], set: { lastMessageAt: now } })
    .returning();
  return { farmer: f, isNew: true };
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
    await db.delete(herds).where(and(eq(herds.farmerId, farmerId), eq(herds.species, l.species), eq(herds.stage, l.stage)));
    if (l.count > 0) {
      await db.insert(herds).values({ farmerId, species: l.species, stage: l.stage, count: l.count, avgMilkLitres: l.avgMilkLitres ?? null });
    }
  }
}

export async function updateFarmer(
  dealerId: string,
  farmerId: string,
  patch: {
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
  const set: Partial<typeof farmers.$inferInsert> = {};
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
  if (Object.keys(set).length) await db.update(farmers).set(set).where(and(eq(farmers.dealerId, dealerId), eq(farmers.id, farmerId)));
  if (patch.herd?.length) await upsertHerd(farmerId, patch.herd);
  return getFarmer(dealerId, farmerId);
}

export async function optOut(dealerId: string, farmerId: string) {
  await db
    .update(farmers)
    .set({ optedOutAt: new Date(), optInReminders: false, optInPriceUpdates: false })
    .where(and(eq(farmers.dealerId, dealerId), eq(farmers.id, farmerId)));
}

export async function optIn(dealerId: string, farmerId: string) {
  await db
    .update(farmers)
    .set({ optedOutAt: null, optInReminders: true })
    .where(and(eq(farmers.dealerId, dealerId), eq(farmers.id, farmerId)));
}

export async function findArea(dealerId: string, nameOrId: string) {
  const list = await db.select().from(areas).where(eq(areas.dealerId, dealerId));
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

export async function farmerProfile(dealerId: string, farmerId: string) {
  const f = await getFarmer(dealerId, farmerId);
  if (!f) return null;
  const herd = await db.select().from(herds).where(eq(herds.farmerId, farmerId)).orderBy(asc(herds.species));
  const area = f.areaId ? (await db.select().from(areas).where(eq(areas.id, f.areaId)).limit(1))[0] ?? null : null;
  const openOrders = await db
    .select()
    .from(orders)
    .where(and(eq(orders.dealerId, dealerId), eq(orders.farmerId, farmerId), inArray(orders.status, ["draft", "confirmed", "dispatched"])))
    .orderBy(desc(orders.createdAt))
    .limit(5);
  const items = openOrders.length
    ? await db.select().from(orderItems).where(inArray(orderItems.orderId, openOrders.map((o) => o.id)))
    : [];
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
      items: items.filter((i) => i.orderId === o.id).map((i) => `${i.qtyBags} x ${i.productName}`),
      trackUrl: `${config.appUrl}/track/${o.publicToken}`,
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
  const where = [eq(farmers.dealerId, dealerId)];
  if (filters.q) {
    const q = `%${filters.q}%`;
    where.push(or(ilike(farmers.name, q), ilike(farmers.phone, q), ilike(farmers.village, q))!);
  }
  if (filters.areaId) where.push(eq(farmers.areaId, filters.areaId));
  if (filters.optIn === "reminders") where.push(eq(farmers.optInReminders, true));
  if (filters.optIn === "price") where.push(eq(farmers.optInPriceUpdates, true));
  if (filters.optIn === "none") where.push(sql`${farmers.optInReminders} = false and ${farmers.optInPriceUpdates} = false`);
  const rows = await db
    .select({ f: farmers, areaName: areas.name, herdCount: sql<number>`(select coalesce(sum(count),0) from herds h where h.farmer_id = "farmers"."id")::int` })
    .from(farmers)
    .leftJoin(areas, eq(areas.id, farmers.areaId))
    .where(and(...where))
    .orderBy(desc(farmers.lastMessageAt), asc(farmers.name));
  const balances = await balancesByFarmer(dealerId);
  let list = rows.map((r) => ({ ...r.f, areaName: r.areaName, herdCount: Number(r.herdCount), balance: balances.get(r.f.id) ?? 0 }));
  if (filters.balance === "owing") list = list.filter((f) => f.balance > 0);
  if (filters.balance === "clear") list = list.filter((f) => f.balance <= 0);
  return list;
}

export async function createFarmer(dealerId: string, p: { phone: string; name?: string | null; village?: string | null; areaId?: string | null; creditLimit?: number }) {
  const e164 = normalizePhone(p.phone);
  if (!e164) throw new Error("Invalid phone number");
  const [f] = await db
    .insert(farmers)
    .values({ dealerId, phone: e164, whatsappChatId: toWhatsAppChatId(e164), name: p.name ?? null, village: p.village ?? null, areaId: p.areaId ?? null, creditLimit: p.creditLimit ?? 0 })
    .returning();
  return f;
}
