const TZ = (typeof process !== "undefined" && process.env?.TZ) || "Asia/Karachi";

export function money(n: number | null | undefined) {
  if (n === null || n === undefined) return "-";
  return `Rs ${Math.round(n).toLocaleString("en-PK")}`;
}

export function dateTime(d: Date | string | null | undefined) {
  if (!d) return "-";
  return new Date(d).toLocaleString("en-PK", { timeZone: TZ, day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" });
}

export function dateOnly(d: Date | string | null | undefined) {
  if (!d) return "-";
  const date = typeof d === "string" && /^\d{4}-\d{2}-\d{2}$/.test(d) ? new Date(`${d}T12:00:00Z`) : new Date(d);
  return date.toLocaleDateString("en-PK", { timeZone: TZ, weekday: "short", day: "numeric", month: "short" });
}

export function ago(d: Date | string | null | undefined) {
  if (!d) return "-";
  const s = Math.round((Date.now() - new Date(d).getTime()) / 1000);
  if (s < 60) return "just now";
  if (s < 3600) return `${Math.round(s / 60)} min ago`;
  if (s < 86400) return `${Math.round(s / 3600)} h ago`;
  return `${Math.round(s / 86400)} d ago`;
}

export function olderThanDays(d: Date | string | null | undefined, days: number): boolean {
  if (!d) return false;
  return Date.now() - new Date(d).getTime() > days * 86_400_000;
}
