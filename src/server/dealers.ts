import { asc, eq } from "drizzle-orm";
import { db } from "@/db";
import { areas, dealers, type Dealer } from "@/db/schema";
import { isOpenNow, openingText } from "@/lib/hours";
import { config } from "@/lib/config";

let cachedDefault: { id: string; at: number } | null = null;

/** Single-dealer installs: the first dealer. Multi-dealer: resolved by Chatwoot inbox id where available. */
export async function getDefaultDealerId(): Promise<string | null> {
  if (cachedDefault && Date.now() - cachedDefault.at < 60_000) return cachedDefault.id;
  const [d] = await db.select({ id: dealers.id }).from(dealers).orderBy(asc(dealers.createdAt)).limit(1);
  if (d) cachedDefault = { id: d.id, at: Date.now() };
  return d?.id ?? null;
}

export async function dealerByInbox(inboxId: number | null | undefined): Promise<string | null> {
  if (inboxId) {
    const [d] = await db.select({ id: dealers.id }).from(dealers).where(eq(dealers.chatwootInboxId, inboxId)).limit(1);
    if (d) return d.id;
  }
  return getDefaultDealerId();
}

export async function getDealer(dealerId: string): Promise<Dealer> {
  const [d] = await db.select().from(dealers).where(eq(dealers.id, dealerId)).limit(1);
  if (!d) throw new Error("Dealer not found");
  return d;
}

export async function dealerPublicInfo(dealerId: string) {
  const d = await getDealer(dealerId);
  const a = await db.select().from(areas).where(eq(areas.dealerId, dealerId)).orderBy(asc(areas.name));
  return {
    id: d.id,
    name: d.name,
    city: d.city,
    phone: d.phone,
    whatsappNumber: d.whatsappNumber,
    hours: d.businessHours,
    isOpenNow: isOpenNow(d.businessHours, new Date(), config.tz),
    openingText: openingText(d.businessHours, new Date(), config.tz),
    vetName: d.vetName,
    vetPhone: d.vetPhone,
    deliveryNote: d.settings?.deliveryNote ?? null,
    areas: a.map((x) => ({ id: x.id, name: x.name, nameUr: x.nameUr, deliveryFee: x.deliveryFee, deliveryDays: x.deliveryDays })),
  };
}
