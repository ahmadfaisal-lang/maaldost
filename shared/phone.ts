/**
 * Phone helpers. Everything is stored as E.164 ("+923001234567").
 * Pakistani local formats are the default: 03001234567, 3001234567, 923001234567, 0092300...
 */
export function normalizePhone(input: string | null | undefined, defaultCountry = "92"): string | null {
  if (!input) return null;
  let raw = String(input).trim();
  // WAHA / WhatsApp chat ids
  const at = raw.indexOf("@");
  if (at >= 0) {
    const domain = raw.slice(at + 1).toLowerCase();
    if (domain !== "c.us" && domain !== "s.whatsapp.net") return null; // groups (@g.us) and @lid are not phones
    raw = raw.slice(0, at);
  }
  const hasPlus = raw.startsWith("+");
  let digits = raw.replace(/\D/g, "");
  if (!digits) return null;

  if (hasPlus) return digits.length >= 8 && digits.length <= 15 ? `+${digits}` : null;
  if (digits.startsWith("00")) digits = digits.slice(2);
  else if (digits.startsWith("0") && digits.length === 11) digits = defaultCountry + digits.slice(1);
  else if (digits.length === 10 && digits.startsWith("3")) digits = defaultCountry + digits;

  if (digits.length < 8 || digits.length > 15) return null;
  return `+${digits}`;
}

/** E.164 -> WAHA chat id ("923001234567@c.us"). */
export function toWhatsAppChatId(phone: string): string | null {
  const e164 = normalizePhone(phone);
  return e164 ? `${e164.slice(1)}@c.us` : null;
}

/** WAHA chat id -> E.164. */
export function fromWhatsAppChatId(chatId: string): string | null {
  return normalizePhone(chatId);
}

/** "+923001234567" -> "0300 1234567" for display. */
export function formatPhoneLocal(phone: string | null | undefined): string {
  if (!phone) return "";
  if (phone.startsWith("+92") && phone.length === 13) return `0${phone.slice(3, 6)} ${phone.slice(6)}`;
  return phone;
}

export function waMeLink(phone: string, text?: string): string {
  const e164 = normalizePhone(phone);
  const digits = e164 ? e164.slice(1) : phone.replace(/\D/g, "");
  return `https://wa.me/${digits}${text ? `?text=${encodeURIComponent(text)}` : ""}`;
}
