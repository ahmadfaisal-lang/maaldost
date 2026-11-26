/** Pure outbound-safety logic (plan rule 8). The DB-backed wrapper lives in src/server/outbound.ts. */

export type OutboundKind = "reorder" | "credit" | "price_update" | "order_update" | "after_hours" | "payment_update";

export interface OutboundFarmer {
  optInReminders: boolean;
  optInPriceUpdates: boolean;
  optedOutAt: Date | null;
  lastMessageAt?: Date | null;
}

/** Messages the farmer did not ask for need an opt-in. Order/payment updates answer the farmer's own order. */
export function isAllowedKind(f: OutboundFarmer, kind: OutboundKind): boolean {
  if (f.optedOutAt) return kind === "order_update" || kind === "payment_update";
  if (kind === "reorder" || kind === "credit") return f.optInReminders;
  if (kind === "price_update") return f.optInPriceUpdates;
  return true;
}

/** Only bot-initiated marketing-like messages count against the cap. */
export function countsTowardCap(kind: OutboundKind): boolean {
  return kind === "reorder" || kind === "credit" || kind === "price_update";
}

export function capRemaining(sentToday: number, limit: number): number {
  return Math.max(0, limit - sentToday);
}

export function randomGapSeconds(min: number, max: number, rnd: () => number = Math.random): number {
  const lo = Math.max(0, Math.min(min, max));
  const hi = Math.max(min, max);
  return Math.round(lo + rnd() * (hi - lo));
}

const URL_RE = /\b(?:https?:\/\/|www\.)\S+|\b[a-z0-9-]+\.(?:com|pk|net|org|io|me|link|ly)\b\S*/gi;

/** No links in a first-time message (a farmer who has never written to us). */
export function stripLinksForFirstContact(text: string, hasMessagedBefore: boolean): string {
  if (hasMessagedBefore) return text;
  return text.replace(URL_RE, "").replace(/[ \t]+\n/g, "\n").replace(/\s{2,}/g, " ").trim();
}
