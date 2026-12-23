import { Link } from "react-router";
import { useApi } from "@/lib/data";

/** WhatsApp connection badge (polls WAHA through the API; never throws). */
export function WhatsAppBadge({ link }: { link: boolean }) {
  const { data, loading } = useApi<{ status: string; reachable?: boolean }>("/api/whatsapp/status");
  if (loading && !data) return <span className="text-xs text-ink-400">checking WhatsApp…</span>;
  const ok = data?.status === "WORKING";
  const label = ok
    ? "WhatsApp connected"
    : data?.status === "SCAN_QR_CODE"
      ? "WhatsApp not connected: scan the QR code"
      : data?.reachable === false || !data
        ? "WhatsApp offline (WAHA unreachable)"
        : `WhatsApp ${String(data.status).toLowerCase()}`;
  const className = `inline-flex items-center gap-2 rounded-full border px-3 py-1 text-xs font-medium ${ok ? "border-brand-100 bg-brand-50 text-brand" : "border-wheat-200 bg-wheat-50 text-wheat-700"}`;
  const content = (
    <>
      <span className={`h-2 w-2 rounded-full ${ok ? "bg-emerald-500" : "bg-amber-500"}`} />
      {label}
    </>
  );
  return link ? (
    <Link to="/settings/whatsapp" className={className}>
      {content}
    </Link>
  ) : (
    <span className={className}>{content}</span>
  );
}

export function LlmBadge({ available }: { available: boolean }) {
  if (available) return null;
  return (
    <Link to="/settings" className="inline-flex items-center gap-2 rounded-full border border-red-200 bg-red-50 px-3 py-1 text-xs font-medium text-red-800">
      <span className="h-2 w-2 rounded-full bg-red-500" />
      LLM key missing
    </Link>
  );
}

export function DryRunBadge({ on }: { on: boolean }) {
  if (!on) return null;
  return <span className="inline-flex items-center rounded-full border border-sky-200 bg-sky-50 px-3 py-1 text-xs font-medium text-sky-800">DRY_RUN: replies are logged, not sent</span>;
}
