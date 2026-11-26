/**
 * Outbound safety, enforced in code (plan rule 8): opt-in, daily cap, STOP, no links in first-time messages.
 * recordOutbound() is the single gate every bot-initiated message passes through.
 */
import { and, count, eq, gte, sql } from "drizzle-orm";
import { db } from "@/db";
import { farmers, outboundLog } from "@/db/schema";
import { config } from "@/lib/config";
import { startOfZonedDay } from "@/lib/hours";
import { capRemaining, countsTowardCap, isAllowedKind, stripLinksForFirstContact, type OutboundKind } from "@/lib/outbound-core";
import { getDealer } from "./dealers";

export async function dailyLimit(dealerId: string) {
  const d = await getDealer(dealerId);
  return d.settings?.outboundDailyLimit ?? config.outbound.dailyLimit;
}

export async function sentToday(dealerId: string) {
  const [r] = await db
    .select({ n: count() })
    .from(outboundLog)
    .where(and(eq(outboundLog.dealerId, dealerId), gte(outboundLog.sentAt, startOfZonedDay(new Date(), config.tz)), sql`${outboundLog.kind} in ('reorder','credit','price_update')`));
  return Number(r?.n ?? 0);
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
 * Reserve one outbound slot. Serialised per dealer with an advisory lock so parallel workflow runs
 * can never exceed the cap.
 */
export async function recordOutbound(
  dealerId: string,
  p: { farmerId: string; kind: OutboundKind; refId?: string | null; text?: string },
): Promise<RecordResult> {
  const limit = await dailyLimit(dealerId);
  return db.transaction(async (tx) => {
    await tx.execute(sql`select pg_advisory_xact_lock(hashtext(${`outbound:${dealerId}`}))`);
    const [f] = await tx.select().from(farmers).where(and(eq(farmers.dealerId, dealerId), eq(farmers.id, p.farmerId))).limit(1);
    if (!f) return { ok: false, status: 404, reason: "farmer_not_found", remaining: 0 } as const;
    if (!isAllowedKind(f, p.kind)) {
      return { ok: false, status: 403, reason: f.optedOutAt ? "opted_out" : "not_opted_in", remaining: 0 } as const;
    }
    // WhatsApp ban-risk rule: bot-initiated messages only to farmers who have a chat with us (they messaged first)
    if (countsTowardCap(p.kind) && !f.lastConversationId && !f.chatwootContactId) {
      return { ok: false, status: 403, reason: "never_messaged", remaining: 0 } as const;
    }
    let remaining = Number.POSITIVE_INFINITY;
    if (countsTowardCap(p.kind)) {
      const [r] = await tx
        .select({ n: count() })
        .from(outboundLog)
        .where(and(eq(outboundLog.dealerId, dealerId), gte(outboundLog.sentAt, startOfZonedDay(new Date(), config.tz)), sql`${outboundLog.kind} in ('reorder','credit','price_update')`));
      remaining = capRemaining(Number(r?.n ?? 0), limit);
      if (remaining <= 0) return { ok: false, status: 409, reason: "cap_reached", remaining: 0 } as const;
    }
    await tx.insert(outboundLog).values({ dealerId, farmerId: p.farmerId, kind: p.kind, refId: p.refId ?? null });
    const text = p.text !== undefined ? stripLinksForFirstContact(p.text, !!f.lastMessageAt) : undefined;
    return { ok: true, remaining: Number.isFinite(remaining) ? remaining - 1 : limit, text } as const;
  });
}
