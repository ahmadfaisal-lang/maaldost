import { isOpenNow, openingText } from "@shared/hours";
import { AreaModel, DealerModel, type Dealer } from "../db/models";
import { config } from "../lib/config";

let cachedDefault: { id: string; at: number } | null = null;

/** Single-dealer installs: the first dealer. Multi-dealer: resolved by Chatwoot inbox id where available. */
export async function getDefaultDealerId(): Promise<string | null> {
  if (cachedDefault && Date.now() - cachedDefault.at < 60_000) return cachedDefault.id;
  const d = await DealerModel.findOne({}, { _id: 1 }).sort({ createdAt: 1 }).lean();
  if (d) cachedDefault = { id: d._id, at: Date.now() };
  else cachedDefault = null;
  return d?._id ?? null;
}

export function clearDealerCache() {
  cachedDefault = null;
}

export async function dealerByInbox(inboxId: number | null | undefined): Promise<string | null> {
  if (inboxId) {
    const d = await DealerModel.findOne({ chatwootInboxId: inboxId }, { _id: 1 }).lean();
    if (d) return d._id;
  }
  return getDefaultDealerId();
}

export async function getDealer(dealerId: string): Promise<Dealer> {
  const d = await DealerModel.findById(dealerId).lean<Dealer>();
  if (!d) throw new Error("Dealer not found");
  return d;
}

export async function dealerPublicInfo(dealerId: string) {
  const d = await getDealer(dealerId);
  const a = await AreaModel.find({ dealerId }).sort({ name: 1 }).lean();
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
