/** Value types shared by the Express API, the Mongoose models and the React client. */

export type Language = "roman_ur" | "ur" | "pa" | "en";
export type Role = "owner" | "staff" | "rider";
export type ProductCategory = "wanda" | "khal" | "binola" | "chokar" | "mineral_mix" | "silage" | "fodder" | "other";
export type AnimalType = "buffalo" | "cow" | "goat" | "sheep" | "calf";
export type Purpose = "milk" | "fattening" | "growth" | "maintenance";
export type Species = "buffalo" | "cow" | "goat" | "sheep";
export type Stage = "milking" | "dry" | "heifer" | "calf" | "fattening";
export type OrderStatus = "draft" | "confirmed" | "dispatched" | "delivered" | "cancelled";
export type OrderSource = "whatsapp_ai" | "whatsapp_staff" | "dashboard";
export type PaymentMethod = "cash" | "jazzcash" | "easypaisa" | "bank" | "credit";
export type PaymentStatus = "unpaid" | "claimed" | "partial" | "paid";
export type HandoffReason = "asked_for_human" | "animal_health" | "complaint" | "out_of_scope" | "low_confidence" | "payment_issue";
export type KnowledgeKind = "feeding_guide" | "faq" | "policy" | "product_sheet";

export interface SearchFilters {
  animal?: AnimalType;
  purpose?: Purpose;
  category?: ProductCategory;
}

export interface BusinessHours {
  day: number; // 0 = Sunday … 6 = Saturday
  open: string; // "08:00"
  close: string; // "20:00"
}

export interface DealerSettings {
  outboundDailyLimit: number;
  humanReplyTimeoutMin: number;
  deliveryNote?: string;
  creditReminderMinDays?: number;
}

export const PRODUCT_CATEGORIES: ProductCategory[] = ["wanda", "khal", "binola", "chokar", "mineral_mix", "silage", "fodder", "other"];
export const ANIMAL_TYPES: AnimalType[] = ["buffalo", "cow", "goat", "sheep", "calf"];
export const PURPOSES: Purpose[] = ["milk", "fattening", "growth", "maintenance"];
export const HANDOFF_REASONS: HandoffReason[] = ["asked_for_human", "animal_health", "complaint", "out_of_scope", "low_confidence", "payment_issue"];
