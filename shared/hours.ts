import type { BusinessHours } from "./types";

export const DEFAULT_TZ = (typeof process !== "undefined" && process.env?.TZ) || "Asia/Karachi";
const DAY_KEYS = ["sun", "mon", "tue", "wed", "thu", "fri", "sat"] as const;
export type DayKey = (typeof DAY_KEYS)[number];
export const DAY_LABELS: Record<DayKey, string> = {
  sun: "Itwaar",
  mon: "Peer",
  tue: "Mangal",
  wed: "Budh",
  thu: "Jumeraat",
  fri: "Jumma",
  sat: "Hafta",
};

/** Wall-clock parts of `date` in a time zone. */
export function zonedParts(date: Date, tz = DEFAULT_TZ) {
  const fmt = new Intl.DateTimeFormat("en-GB", {
    timeZone: tz,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    weekday: "short",
    hour12: false,
  });
  const parts = Object.fromEntries(fmt.formatToParts(date).map((p) => [p.type, p.value]));
  const weekday = String(parts.weekday).toLowerCase().slice(0, 3) as DayKey;
  return {
    year: Number(parts.year),
    month: Number(parts.month),
    day: Number(parts.day),
    hour: Number(parts.hour) % 24,
    minute: Number(parts.minute),
    weekday,
    dayIndex: DAY_KEYS.indexOf(weekday),
    isoDate: `${parts.year}-${parts.month}-${parts.day}`,
  };
}

const toMin = (hhmm: string) => {
  const [h, m] = hhmm.split(":").map(Number);
  return h * 60 + (m || 0);
};

export function isOpenNow(hours: BusinessHours[], now = new Date(), tz = DEFAULT_TZ): boolean {
  if (!hours?.length) return true;
  const p = zonedParts(now, tz);
  const mins = p.hour * 60 + p.minute;
  return hours.some((h) => h.day === p.dayIndex && mins >= toMin(h.open) && mins < toMin(h.close));
}

/** Next opening as {dayKey, time, isToday}; null when no hours are set. */
export function nextOpening(hours: BusinessHours[], now = new Date(), tz = DEFAULT_TZ) {
  if (!hours?.length) return null;
  const p = zonedParts(now, tz);
  const mins = p.hour * 60 + p.minute;
  for (let offset = 0; offset < 8; offset++) {
    const dayIndex = (p.dayIndex + offset) % 7;
    const candidates = hours
      .filter((h) => h.day === dayIndex)
      .filter((h) => offset > 0 || toMin(h.open) > mins)
      .sort((a, b) => toMin(a.open) - toMin(b.open));
    if (candidates.length) {
      return { dayKey: DAY_KEYS[dayIndex], time: candidates[0].open, isToday: offset === 0, isTomorrow: offset === 1 };
    }
  }
  return null;
}

export function openingText(hours: BusinessHours[], now = new Date(), tz = DEFAULT_TZ): string {
  const n = nextOpening(hours, now, tz);
  if (!n) return "";
  const when = n.isToday ? "aaj" : n.isTomorrow ? "kal" : DAY_LABELS[n.dayKey];
  return `Dukaan ${when} ${n.time} baje khulegi.`;
}

/** Add days to a YYYY-MM-DD string (calendar math, no TZ drift). */
export function addDaysIso(iso: string, days: number): string {
  const d = new Date(`${iso}T12:00:00Z`);
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
}

export function weekdayOfIso(iso: string): DayKey {
  return DAY_KEYS[new Date(`${iso}T12:00:00Z`).getUTCDay()];
}

/**
 * Next delivery date for an area: the first day after today whose weekday is in deliveryDays.
 * No delivery days configured -> tomorrow.
 */
export function nextDeliveryDate(deliveryDays: string[] | null | undefined, now = new Date(), tz = DEFAULT_TZ): string {
  const today = zonedParts(now, tz).isoDate;
  const days = (deliveryDays ?? []).map((d) => d.toLowerCase().slice(0, 3));
  if (!days.length) return addDaysIso(today, 1);
  for (let i = 1; i <= 7; i++) {
    const iso = addDaysIso(today, i);
    if (days.includes(weekdayOfIso(iso))) return iso;
  }
  return addDaysIso(today, 1);
}

export function startOfZonedDay(now = new Date(), tz = DEFAULT_TZ): Date {
  const p = zonedParts(now, tz);
  // offset between tz wall time and UTC at `now`
  const asUtc = Date.UTC(p.year, p.month - 1, p.day, p.hour, p.minute);
  const offsetMs = asUtc - Math.floor(now.getTime() / 60000) * 60000;
  return new Date(Date.UTC(p.year, p.month - 1, p.day) - offsetMs);
}

export function formatDateUr(iso: string | null | undefined): string {
  if (!iso) return "";
  const d = new Date(`${iso}T12:00:00Z`);
  const day = DAY_LABELS[weekdayOfIso(iso)];
  return `${day} ${d.getUTCDate()}/${d.getUTCMonth() + 1}`;
}
