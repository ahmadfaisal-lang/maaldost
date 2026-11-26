/** Pure order logic: totals, credit-limit checks, status transitions. */
import type { OrderStatus, PaymentMethod } from "@/db/schema";

export interface PricedItem {
  qtyBags: number;
  unitPrice: number;
}

export function computeTotals(items: PricedItem[], deliveryFee: number) {
  const lines = items.map((i) => ({ ...i, lineTotal: Math.round(i.qtyBags * i.unitPrice) }));
  const subtotal = lines.reduce((s, l) => s + l.lineTotal, 0);
  const fee = items.length ? Math.max(0, Math.round(deliveryFee)) : 0;
  return { lines, subtotal, deliveryFee: fee, total: subtotal + fee };
}

/** balance = amount the farmer currently owes (debits - credits). */
export function creditCheck(balance: number, creditLimit: number, orderTotal: number) {
  const available = Math.max(0, creditLimit - Math.max(0, balance));
  return { allowed: creditLimit > 0 && orderTotal <= available, available, needed: orderTotal };
}

export const ORDER_TRANSITIONS: Record<OrderStatus, OrderStatus[]> = {
  draft: ["confirmed", "cancelled"],
  confirmed: ["dispatched", "cancelled", "delivered"],
  dispatched: ["delivered"],
  delivered: [],
  cancelled: [],
};

export function canTransition(from: OrderStatus, to: OrderStatus): boolean {
  return ORDER_TRANSITIONS[from]?.includes(to) ?? false;
}

export function canCancel(status: OrderStatus): boolean {
  return status === "draft" || status === "confirmed";
}

export const PAYMENT_METHODS: PaymentMethod[] = ["cash", "jazzcash", "easypaisa", "bank", "credit"];

export function parsePaymentMethod(input: string | null | undefined): PaymentMethod | null {
  if (!input) return null;
  const s = input.toLowerCase().replace(/[\s_-]+/g, "");
  if (/jazz/.test(s)) return "jazzcash";
  if (/easy|ezpaisa|easypesa/.test(s)) return "easypaisa";
  if (/udhaar|udhar|credit|baad/.test(s)) return "credit";
  if (/bank|transfer|ibft|raast/.test(s)) return "bank";
  if (/cash|naqd|nakad|cod/.test(s)) return "cash";
  return null;
}

export function orderCode(n: number | bigint | string): string {
  return `MD-${n}`;
}

export function randomToken(bytes = 12): string {
  const arr = new Uint8Array(bytes);
  crypto.getRandomValues(arr);
  return Array.from(arr, (b) => b.toString(36).padStart(2, "0")).join("").slice(0, bytes * 2);
}
