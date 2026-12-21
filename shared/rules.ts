/**
 * Hard rules that run BEFORE the LLM (plan Section 7.2 step 5 and 7.5).
 * Deterministic and unit-tested: STOP / opt-out, ask-for-human, animal illness.
 */
import { containsPhrase, normalizeText } from "./text";

export type HardRule =
  | { action: "optout"; matched: string }
  | { action: "handoff"; reason: "asked_for_human" | "animal_health"; matched: string }
  | { action: "none" };

/** Whole-message opt-out commands. Only short messages count, so "order band karo" is not an opt-out. */
export const STOP_PHRASES = [
  "stop",
  "stop karo",
  "unsubscribe",
  "band karo",
  "band kar do",
  "band kardo",
  "bnd karo",
  "msg band karo",
  "message band karo",
  "messages band karo",
  "mat bhejo",
  "message mat bhejo",
  "message na bhejo",
  "reminder band karo",
  "بند کرو",
  "بند کر دو",
  "میسج بند کرو",
  "سٹاپ",
];

export const HUMAN_PHRASES = [
  "insaan",
  "insan",
  "insaan se baat",
  "bande se baat",
  "banday se baat",
  "bande nal gal",
  "kisi bande",
  "kisi banday",
  "kisi se baat",
  "kisi insaan",
  "admi se baat",
  "aadmi se baat",
  "real person",
  "human",
  "agent",
  "staff se baat",
  "manager",
  "malik se baat",
  "owner se baat",
  "seth se baat",
  "call karo",
  "call kar do",
  "phone karo",
  "baat karwao",
  "baat karwa do",
  "انسان",
  "بندے سے بات",
  "کسی بندے",
  "بات کرواؤ",
];

/** Signs of illness / medicine questions. Any hit -> human/vet, never AI advice. */
export const ILLNESS_PHRASES = [
  "bemaar",
  "bimar",
  "beemar",
  "bimaar",
  "beemaar",
  "bemar",
  "bukhar",
  "bukhaar",
  "bokhar",
  "fever",
  "tap",
  "chara nahi kha",
  "chara nahi khati",
  "chara nahi khaati",
  "chara nahi kha rahi",
  "chara nahi kha raha",
  "chara chhor",
  "chara chor",
  "khana nahi kha",
  "kuch nahi kha",
  "nahi kha rahi",
  "nahi kha raha",
  "khurak chhor",
  "phool gayi",
  "phool gaya",
  "phool gai",
  "pet phool",
  "phooli hui",
  "afara",
  "aphara",
  "apharah",
  "bloat",
  "bloating",
  "khoon",
  "blood",
  "dast",
  "diarrhea",
  "diarrhoea",
  "loose motion",
  "pechish",
  "sozish",
  "soojan",
  "sujan",
  "thanon",
  "thun",
  "mastitis",
  "zakhm",
  "zakham",
  "wound",
  "lungri",
  "langri",
  "limping",
  "lame",
  "injection",
  "teeka",
  "tika",
  "dawai",
  "dawa",
  "dwai",
  "medicine",
  "ilaj",
  "ilaaj",
  "dose",
  "antibiotic",
  "oxytocin",
  "oxitocin",
  "hormone",
  "bst",
  "dudh utarne ka",
  "doodh utarne ka",
  "mar gayi",
  "mar gaya",
  "mar gai",
  "jhaag",
  "saans",
  "khansi",
  "cough",
  "zehar",
  "poison",
  "bacha gir",
  "garbh gir",
  "abortion",
  "jer nahi",
  "placenta",
  "ulti",
  "behosh",
  "kaanp",
  "lumpy",
  "mooh khur",
  "munh khur",
  "foot and mouth",
  "sick",
  "ill",
  "disease",
  "infection",
  "بیمار",
  "بخار",
  "خون",
  "دست",
  "سوجن",
  "زخم",
  "دوائی",
  "انجکشن",
  "ٹیکہ",
  "علاج",
];

function firstHit(normalized: string, phrases: string[]): string | null {
  for (const p of phrases) if (containsPhrase(normalized, p)) return p;
  return null;
}

export function isStopMessage(text: string): string | null {
  const n = normalizeText(text);
  if (!n) return null;
  const words = n.split(" ").length;
  if (words > 5) return null;
  for (const p of STOP_PHRASES) {
    const np = normalizeText(p);
    if (n === np || n === `${np} please` || n === `please ${np}` || n.startsWith(`${np} `) || n.endsWith(` ${np}`)) {
      // "order band karo" / "order cancel" are not opt-outs
      if (/\b(order|delivery|supply|cancel)\b/.test(n)) return null;
      return p;
    }
  }
  return null;
}

export function detectHardRule(text: string | null | undefined): HardRule {
  const raw = text ?? "";
  const n = normalizeText(raw);
  if (!n) return { action: "none" };
  const stop = isStopMessage(raw);
  if (stop) return { action: "optout", matched: stop };
  const ill = firstHit(n, ILLNESS_PHRASES);
  if (ill) return { action: "handoff", reason: "animal_health", matched: ill };
  const human = firstHit(n, HUMAN_PHRASES);
  if (human) return { action: "handoff", reason: "asked_for_human", matched: human };
  return { action: "none" };
}

/** Clear "yes" to an order summary. Negations win. */
export function isAffirmative(text: string): boolean {
  const n = normalizeText(text);
  if (!n) return /👍|✅|👌/.test(text ?? "");
  if (/\b(nahi|na|no|mat|cancel|ruk|ruko|nhi|wait)\b/.test(n) || n.includes("نہیں")) return false;
  const yes = [
    "haan",
    "han",
    "haa",
    "ha",
    "hn",
    "ji",
    "jee",
    "g",
    "ji haan",
    "yes",
    "yep",
    "ok",
    "okay",
    "okk",
    "confirm",
    "confirmed",
    "theek hai",
    "thik hai",
    "theek",
    "thik",
    "sahi hai",
    "done",
    "kar do",
    "kardo",
    "bhej do",
    "bhejo",
    "ہاں",
    "جی",
    "ٹھیک ہے",
  ];
  if (/👍|✅|👌/.test(text)) return true;
  return yes.some((y) => containsPhrase(n, y));
}

/** "START" re-enables reminders after an opt-out. */
export function isStartMessage(text: string): boolean {
  const n = normalizeText(text);
  return n === "start" || n === "start karo" || n === "shuru karo" || n === "reminder chalu karo" || n === "شروع کرو";
}

/** Second safety layer on the LLM's reply: medicine/dose language is never sent. */
export const FORBIDDEN_REPLY_PATTERNS: RegExp[] = [
  /\binjection\b/i,
  /\binjections\b/i,
  /\bdose\b/i,
  /\bdosage\b/i,
  /\b\d+\s?mg\b/i,
  /\bmg\b/i,
  /\bml\b.*\b(inject|dawai|medicine)/i,
  /\bantibiotic/i,
  /\bteeka\b/i,
  /\bdawai\s+(dein|do|den|lagayen|pilayen|khilayen)/i,
  /\bmedicine\s+(give|dein|do)/i,
  /انجکشن/,
  /ٹیکہ/,
];

export function replyViolatesHealthRule(reply: string): boolean {
  return FORBIDDEN_REPLY_PATTERNS.some((re) => re.test(reply));
}

/** Per-day feed amounts must come from calculate_ration. */
export function replyHasFeedAmount(reply: string): boolean {
  return /\d+(\.\d+)?\s*(kg|kilo)\b[^\n]{0,25}\b(roz|rozana|daily|per day|din|har din|day)\b/i.test(reply) ||
    /\b(roz|rozana|daily|per day)\b[^\n]{0,25}\d+(\.\d+)?\s*(kg|kilo)\b/i.test(reply);
}
