import Link from "next/link";
import { waha } from "@/lib/waha";
import { config } from "@/lib/config";

/** WhatsApp connection badge (server component; never throws). */
export async function WhatsAppBadge() {
  const s = await waha.sessionStatus().catch(() => null);
  const ok = s?.status === "WORKING";
  const label = ok ? "WhatsApp connected" : s?.status === "SCAN_QR_CODE" ? "WhatsApp not connected: scan the QR code" : s?.reachable === false || !s ? "WhatsApp offline (WAHA unreachable)" : `WhatsApp ${String(s.status).toLowerCase()}`;
  return (
    <Link
      href="/settings/whatsapp"
      className={`inline-flex items-center gap-2 rounded-full border px-3 py-1 text-xs font-medium ${ok ? "border-brand-100 bg-brand-50 text-brand" : "border-wheat-200 bg-wheat-50 text-wheat-700"}`}
    >
      <span className={`h-2 w-2 rounded-full ${ok ? "bg-emerald-500" : "bg-amber-500"}`} />
      {label}
    </Link>
  );
}

export function LlmBadge() {
  if (config.ai.llmAvailable) return null;
  return (
    <Link href="/settings" className="inline-flex items-center gap-2 rounded-full border border-red-200 bg-red-50 px-3 py-1 text-xs font-medium text-red-800">
      <span className="h-2 w-2 rounded-full bg-red-500" />
      LLM key missing
    </Link>
  );
}

export function DryRunBadge() {
  if (!config.dryRun) return null;
  return <span className="inline-flex items-center rounded-full border border-sky-200 bg-sky-50 px-3 py-1 text-xs font-medium text-sky-800">DRY_RUN: replies are logged, not sent</span>;
}
