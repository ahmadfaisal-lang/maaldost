/** Short Roman Urdu message templates (plan Section 8). */
import { formatDateUr } from "./hours";
import { rs } from "./labels";

const hi = (name?: string | null) => (name ? `${name} sahib` : "Janab");

export const templates = {
  reorder: (p: { name?: string | null; bags: number; daysLeft: number; dealer: string }) =>
    `Assalam o alaikum ${hi(p.name)}! ${p.dealer} se: aapki ${p.bags} bori ~${Math.max(0, Math.round(p.daysLeft))} din mein khatam ho jayengi.\nDobara order ke liye 'haan' likhein. Band karne ke liye STOP likhein.`,
  /** staff send it by hand and we cannot work out how long the feed lasts (no herd or no delivered order) */
  reorderGeneral: (p: { name?: string | null; dealer: string }) =>
    `Assalam o alaikum ${hi(p.name)}! ${p.dealer} se: agar wanda khatam hone wala hai to abhi order kar dein.\nDobara order ke liye 'haan' likhein. Band karne ke liye STOP likhein.`,
  /** payment due: unpaid orders and udhaar together */
  credit: (p: { name?: string | null; balance: number; orders?: string[]; dealer: string }) =>
    `Assalam o alaikum ${hi(p.name)}. ${p.dealer} ki taraf se yaad-dehani: aapki payment ${rs(p.balance)} baqi hai${p.orders?.length ? ` (order ${p.orders.slice(0, 4).join(", ")}${p.orders.length > 4 ? " waghera" : ""})` : ""}.\nJazzCash/Easypaisa kar ke screenshot yahan bhej dein. Agar payment kar di hai to humein bata dein. STOP likhein to reminder band.`,
  priceUpdate: (p: { name?: string | null; text: string; dealer: string }) =>
    `${p.dealer} rate update: ${p.text}\nOrder ke liye bori ki tadaad likhein. STOP likhein to updates band.`,
  orderConfirmed: (p: { code: string; total: number; deliveryDate?: string | null; trackUrl?: string | null }) =>
    `Shukriya! Aapka order ${p.code} confirm ho gaya. Total ${rs(p.total)}.${p.deliveryDate ? `\nDelivery: ${formatDateUr(p.deliveryDate)}.` : ""}${p.trackUrl ? `\nTrack: ${p.trackUrl}` : "\nOrder ka haal jaanne ke liye yahin likhein: mera order kahan hai?"}`,
  orderDispatched: (p: { code: string; rider?: string | null; riderPhone?: string | null }) =>
    `Aapka order ${p.code} rawana ho gaya hai.${p.rider ? ` Rider: ${p.rider}${p.riderPhone ? ` (${p.riderPhone})` : ""}.` : ""}`,
  orderDelivered: (p: { code: string }) => `Aapka order ${p.code} deliver ho gaya. Shukriya! Koi masla ho to yahan likhein.`,
  orderCancelled: (p: { code: string }) => `Aapka order ${p.code} cancel kar diya gaya hai.`,
  paymentClaimed: (p: { amount: number; code?: string | null }) =>
    p.code
      ? `${rs(p.amount)} ki payment mili, order ${p.code} se match hui. Staff confirm karega.`
      : `${rs(p.amount)} ki payment ki screenshot mil gayi. Staff check kar ke confirm karega.`,
  paymentVerified: (p: { amount: number; code?: string | null }) =>
    `Aapki ${rs(p.amount)} ki payment confirm ho gayi${p.code ? ` (order ${p.code})` : ""}. Shukriya!`,
  paymentRejected: (p: { amount: number; reason?: string | null }) =>
    `Maazrat, ${rs(p.amount)} ki payment confirm nahi ho saki${p.reason ? ` (${p.reason})` : ""}. Hamara banda aap se raabta karega.`,
  optedOut: () => "Theek hai, ab aap ko reminder/rate update nahi bheje jayenge. Dobara chahiye hon to 'START' likhein.",
  handoffHuman: (p: { isOpenNow: boolean; openingText?: string }) =>
    p.isOpenNow
      ? "Theek hai, hamara banda thori der mein aap se baat karega."
      : `Theek hai, hamara banda aap se baat karega. ${p.openingText ?? ""}`.trim(),
  handoffHealth: (p: { vetName?: string | null; vetPhone?: string | null }) =>
    `Jaanwar ki sehat ka masla ho to foran doctor (vet) se raabta karein${p.vetName || p.vetPhone ? `: ${[p.vetName, p.vetPhone].filter(Boolean).join(" ")}` : ""}. Main is bare mein mashwara nahi de sakta. Hamara banda bhi aap se raabta karega.`,
  handoffGeneric: () => "Hamara banda jald aap se baat karega.",
  errorFallback: () => "Maazrat, abhi masla aa gaya. Hamara banda jald jawab dega.",
  afterHours: (p: { openingText: string }) =>
    `Is waqt dukaan band hai. ${p.openingText} Hamara banda khulte hi jawab dega.`.trim(),
  staffAlertOrder: (p: { code: string; farmer: string; phone: string; items: string; total: number; area?: string | null; address?: string | null; mapUrl?: string | null; payment: string }) =>
    `🧾 Naya order ${p.code}\n${p.farmer} (${p.phone})\n${p.items}\nTotal ${rs(p.total)} · ${p.payment}${p.area ? `\nArea: ${p.area}` : ""}${p.address ? `\nPata: ${p.address}` : ""}${p.mapUrl ? `\nMap: ${p.mapUrl}` : ""}`,
  staffStaleHandoff: (p: { farmer: string; minutes: number; reason: string; link?: string }) =>
    `⏰ ${p.farmer} ${p.minutes} min se jawab ka intezar kar raha hai (${p.reason}).${p.link ? `\n${p.link}` : ""}`,
};

export type TemplateName = keyof typeof templates;
