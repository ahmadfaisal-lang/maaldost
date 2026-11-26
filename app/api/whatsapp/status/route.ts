import { waha } from "@/lib/waha";
import { withSession } from "@/server/http";

export const GET = withSession(async () => {
  const s = await waha.sessionStatus();
  return { ...s, connected: s.status === "WORKING", message: s.status === "WORKING" ? "WhatsApp connected" : s.status === "SCAN_QR_CODE" ? "WhatsApp not connected: scan the QR code" : `WhatsApp ${s.status}` };
});
