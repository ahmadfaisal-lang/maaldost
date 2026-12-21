/**
 * Outbound safety, enforced in code (plan rule 8): opt-in, daily cap, STOP, no links in first-time messages.
 * recordOutbound() is the single gate every bot-initiated message passes through.
 */
import { startOfZonedDay, zonedParts } from "@shared/hours";
import { capRemaining, countsTowardCap, isAllowedKind, stripLinksForFirstContact, type OutboundKind } from "@shared/outbound-core";
import { FarmerModel, OutboundDayModel, OutboundLogModel, type Farmer } from "../db/models";
import { config } from "../lib/config";
import { getDealer } from "./dealers";

const CAPPED_KINDS = ["reorder", "credit", "price_update"];

export async function dailyLimit(dealerId: string) {
  const d = await getDealer(dealerId);
  return d.settings?.outboundDailyLimit ?? config.outbound.dailyLimit;
}

export async function sentToday(dealerId: string) {
  return OutboundLogModel.countDocuments({ dealerId, sentAt: { $gte: startOfZonedDay(new Date(), config.tz) }, kind: { $in: CAPPED_KINDS } });
}

export async function outboundStatus(dealerId: string) {
  const limit = await dailyLimit(dealerId);
  const sent = await sentToday(dealerId);
  return { limit, sentToday: sent, remaining: capRemaining(sent, limit), minGapSeconds: config.outbound.minGap, maxGapSeconds: config.outbound.maxGap };
}

export type RecordResult =
  | { ok: true; remaining: number; text?: string }
  | { ok: false; status: 409 | 403 | 404; reason: "cap_reached" | "not_opted_in" | "opted_out" | "farmer_not_found" | "never_messaged"; remaining: number };

/**
 * Reserve one outbound slot for today. The per-dealer, per-day counter is incremented with a single atomic
 * findOneAndUpdate guarded by `count < limit`, so parallel workflow runs can never exceed the cap
 * (this replaces the Postgres advisory lock).
 */
async function reserveSlot(dealerId: string, limit: number): Promise<number | null> {
  const key = `${dealerId}:${zonedParts(new Date(), config.tz).isoDate}`;
  // keep the counter in step with the log (e.g. after a restore or manual cleanup)
  await OutboundDayModel.updateOne({ _id: key }, { $setOnInsert: { count: await sentToday(dealerId) } }, { upsert: true });
  const r = await OutboundDayModel.findOneAndUpdate({ _id: key, count: { $lt: limit } }, { $inc: { count: 1 } }, { returnDocument: "after" }).lean();
  return r ? limit - r.count : null;
}

export async function recordOutbound(dealerId: string, p: { farmerId: string; kind: OutboundKind; refId?: string | null; text?: string }): Promise<RecordResult> {
  const limit = await dailyLimit(dealerId);
  const f = await FarmerModel.findOne({ _id: p.farmerId, dealerId }).lean<Farmer>();
  if (!f) return { ok: false, status: 404, reason: "farmer_not_found", remaining: 0 };
  if (!isAllowedKind(f, p.kind)) return { ok: false, status: 403, reason: f.optedOutAt ? "opted_out" : "not_opted_in", remaining: 0 };
  // WhatsApp ban-risk rule: bot-initiated messages only to farmers who have a chat with us (they messaged first)
  if (countsTowardCap(p.kind) && !f.lastConversationId && !f.chatwootContactId) return { ok: false, status: 403, reason: "never_messaged", remaining: 0 };

  let remaining = Number.POSITIVE_INFINITY;
  if (countsTowardCap(p.kind)) {
    const left = await reserveSlot(dealerId, limit);
    if (left === null) return { ok: false, status: 409, reason: "cap_reached", remaining: 0 };
    remaining = left + 1; // before this message
  }
  await OutboundLogModel.create({ dealerId, farmerId: p.farmerId, kind: p.kind, refId: p.refId ?? null });
  const text = p.text !== undefined ? stripLinksForFirstContact(p.text, !!f.lastMessageAt) : undefined;
  return { ok: true, remaining: Number.isFinite(remaining) ? remaining - 1 : limit, text };
}
