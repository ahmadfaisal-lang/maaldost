/** Text normalization for Roman Urdu / Urdu / Punjabi / English farmer messages. */

const EMOJI_RE = /[\p{Extended_Pictographic}\u{FE0F}\u{200D}\u{1F3FB}-\u{1F3FF}]/gu;

/** Common Roman Urdu spelling variants -> one canonical spelling. Order matters a little. */
const SPELLING: Array<[RegExp, string]> = [
  // "ho gaye / chali gayi" (= went) must not be read as "gaye" (= cow)
  [/\b(ho|hogi|chale|chali|chala|aa|a|le|de|reh|rah|mar|khatam|ban|bun) (gaye|gai|gayi|gae|gya|gaya)\b/g, "$1 gayi"],
  [/\b(dudh|doud|dodh|doodh|dhoodh|dood|dhudh|doodhh)\b/g, "doodh"],
  [/\b(bhens|bhes|bhains|bhainss|bhens|bhainsain|bhainsen|bhainsein|bhanse|bhensain|bhainse|majh|majjh|mhj|mainh)\b/g, "bhains"],
  [/\b(gaey|gaye|gaay|gae|gai|gay|gaan|gaain|gayein|gaen|gaai)\b/g, "gaye"],
  [/\b(wnda|wandaa|vanda|wanda|wandda|wandha|ونڈا)\b/g, "wanda"],
  [/\b(benola|binaula|binola|banola|binolla|baenola)\b/g, "binola"],
  [/\b(chokr|choker|chokar|chokkar|chhokar)\b/g, "chokar"],
  [/\b(boori|bory|bori|boriyan|boriyaan|borian|bag|bags|bori?yan)\b/g, "bori"],
  [/\b(keemat|kimat|qimat|qeemat|qeematt|qeemt)\b/g, "qeemat"],
  [/\b(ret|rate|reat|rait|rates)\b/g, "rate"],
  [/\b(barhane|badhane|barhanay|barhaane|barhany|bharane|barhaney|barhai|barhanai|barhaye|barhaey|bdhane)\b/g, "barhane"],
  [/\b(bakri|bakriyan|bakrian|bakree)\b/g, "bakri"],
  [/\b(bher|bheer|bhed|bheir|bheren)\b/g, "bheer"],
  [/\b(katta|katti|katte|kattay|katay|kata|kati|vachha|wachha|wacha|vacha|bachha|bacha|wachhi|vachhi|wachi)\b/g, "katta"],
  [/\b(khall|khal|khul)\b/g, "khal"],
  [/\b(sarson|sarsoon|sarsun|sarhon)\b/g, "sarson"],
  [/\b(udhar|udhaar|udhaarr|udhr|udaar)\b/g, "udhaar"],
  [/\b(litre|liter|litr|ltr|litter|leter)\b/g, "litre"],
  [/\b(kilo|kilogram|kgs)\b/g, "kg"],
  [/\b(chahiye|chahye|chaiye|chahiay|chaheye|chahiya)\b/g, "chahiye"],
  [/\b(kitni|kitna|kitne|kitnay)\b/g, "kitni"],
  [/\b(nahi|nai|nahin|nhi|nahe|ni)\b/g, "nahi"],
];

export function stripEmojis(s: string): string {
  return s.replace(EMOJI_RE, " ");
}

export function normalizeText(input: string): string {
  let s = stripEmojis(input ?? "").toLowerCase();
  s = s.normalize("NFKC");
  // Urdu punctuation / zero-width chars
  s = s.replace(/[‌​؟۔،]/g, " ");
  s = s.replace(/[“”"'`’!?.,;:()[\]{}<>|/\\*_~^=+-]+/g, " ");
  for (const [re, rep] of SPELLING) s = s.replace(re, rep);
  // squash 3+ repeated latin letters ("haaaan" -> "haan")
  s = s.replace(/([a-z])\1{2,}/g, "$1$1");
  return s.replace(/\s+/g, " ").trim();
}

export function tokenize(s: string): string[] {
  return normalizeText(s)
    .split(" ")
    .filter((t) => t.length > 0);
}

/** True if the normalized text contains `phrase` on word boundaries (works for Urdu script too). */
export function containsPhrase(normalized: string, phrase: string): boolean {
  const p = normalizeText(phrase);
  if (!p) return false;
  const hay = ` ${normalized} `;
  return hay.includes(` ${p} `);
}

export function hasUrduScript(s: string): boolean {
  return /[؀-ۿ]/.test(s);
}

export function detectLanguage(s: string): "ur" | "roman_ur" | "en" | "pa" {
  if (hasUrduScript(s)) return "ur";
  const n = normalizeText(s);
  const pa = /\b(tusi|tuhanu|kinni|kinna|menu|mainu|saanu|ki haal|kiddan|onu|ehnu|vi|nahin ji|aa gaya|kithe)\b/;
  if (pa.test(n)) return "pa";
  const ru = /\b(hai|hain|ka|ki|ke|mein|meri|mera|kya|kitni|doodh|bhains|wanda|bori|chahiye|nahi|aap|kar|karo|do|haan|ji)\b/;
  if (ru.test(n)) return "roman_ur";
  return "en";
}

export function hashString(s: string): string {
  // FNV-1a 32-bit, hex
  let h = 0x811c9dc5;
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i);
    h = Math.imul(h, 0x01000193);
  }
  return (h >>> 0).toString(16).padStart(8, "0");
}

/** Escape a user string for use inside a RegExp (Mongo $regex filters). */
export function escapeRegex(s: string): string {
  return s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}
