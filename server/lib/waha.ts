/** WAHA (WhatsApp HTTP API) client. Header X-Api-Key. Used for status/QR and staff alerts (and Plan B). */
import { config } from "./config";
import { httpJson, type HttpResult } from "./http";
import { toWhatsAppChatId } from "@shared/phone";

function headers(extra: Record<string, string> = {}) {
  return { "content-type": "application/json", "X-Api-Key": config.waha.apiKey, ...extra };
}

export type WahaStatus = "STOPPED" | "STARTING" | "SCAN_QR_CODE" | "WORKING" | "FAILED" | "UNKNOWN";

export const waha = {
  async ping() {
    const r = await httpJson(`${config.waha.url}/ping`, { timeoutMs: 4000 });
    return r.ok;
  },

  async sessionStatus(session = config.waha.session) {
    const r = await httpJson<{ name: string; status: WahaStatus; me?: { id: string; pushName?: string } | null; engine?: { engine?: string } }>(
      `${config.waha.url}/api/sessions/${encodeURIComponent(session)}`,
      { headers: headers(), timeoutMs: 5000 },
    );
    if (!r.ok) {
      return {
        reachable: r.status !== 0,
        status: (r.status === 404 ? "STOPPED" : "UNKNOWN") as WahaStatus,
        me: null,
        error: r.error,
      };
    }
    return { reachable: true, status: r.data?.status ?? "UNKNOWN", me: r.data?.me ?? null, engine: r.data?.engine?.engine };
  },

  /** QR as base64 PNG (only while status is SCAN_QR_CODE). */
  async qr(session = config.waha.session): Promise<{ mimetype: string; data: string } | null> {
    const r = await httpJson<{ mimetype: string; data: string }>(
      `${config.waha.url}/api/${encodeURIComponent(session)}/auth/qr?format=image`,
      { headers: headers({ accept: "application/json" }), timeoutMs: 8000 },
    );
    return r.ok && r.data?.data ? r.data : null;
  },

  /**
   * Bring the session to a state that shows a QR (or reconnects a linked phone).
   * A QR that nobody scans in time leaves the session FAILED, and WAHA ignores /start for a FAILED session
   * ("Session is already running"), so FAILED needs /restart. Does nothing while it is starting, showing a QR or linked.
   */
  async startSession(session = config.waha.session): Promise<HttpResult & { action: "none" | "start" | "restart" }> {
    const { status } = await waha.sessionStatus(session);
    if (status === "WORKING" || status === "SCAN_QR_CODE" || status === "STARTING") {
      return { ok: true, status: 200, data: null, action: "none" };
    }
    const action = status === "STOPPED" ? "start" : "restart";
    const r = await httpJson(`${config.waha.url}/api/sessions/${encodeURIComponent(session)}/${action}`, {
      method: "POST",
      headers: headers(),
    });
    return { ...r, action };
  },

  /** WhatsApp hides numbers in groups behind LIDs ("123...@lid"); WAHA knows the phone ("pn") once it has seen it. */
  async lidToPhoneJid(lid: string, session = config.waha.session): Promise<string | null> {
    const r = await httpJson<{ lid?: string; pn?: string | null }>(
      `${config.waha.url}/api/${encodeURIComponent(session)}/lids/${encodeURIComponent(lid)}`,
      { headers: headers(), timeoutMs: 5000 },
    );
    return r.ok && r.data?.pn ? String(r.data.pn) : null;
  },

  async sendText(phoneOrChatId: string, text: string, session = config.waha.session) {
    const chatId = phoneOrChatId.includes("@") ? phoneOrChatId : toWhatsAppChatId(phoneOrChatId);
    if (!chatId) return { ok: false, status: 0, data: null, error: "invalid phone" };
    return httpJson(`${config.waha.url}/api/sendText`, {
      method: "POST",
      headers: headers(),
      body: JSON.stringify({ session, chatId, text }),
    });
  },

  async sendFile(phoneOrChatId: string, file: ({ url: string } | { data: string }) & { mimetype: string; filename?: string }, caption?: string, session = config.waha.session) {
    const chatId = phoneOrChatId.includes("@") ? phoneOrChatId : toWhatsAppChatId(phoneOrChatId);
    if (!chatId) return { ok: false, status: 0, data: null, error: "invalid phone" };
    return httpJson(`${config.waha.url}/api/sendFile`, {
      method: "POST",
      headers: headers(),
      body: JSON.stringify({ session, chatId, file, caption }),
      timeoutMs: 20_000,
    });
  },

  async downloadMedia(url: string): Promise<{ data: Uint8Array; mimeType: string } | null> {
    try {
      const res = await fetch(url, { headers: { "X-Api-Key": config.waha.apiKey }, signal: AbortSignal.timeout(20_000) });
      if (!res.ok) return null;
      return { data: new Uint8Array(await res.arrayBuffer()), mimeType: res.headers.get("content-type") ?? "application/octet-stream" };
    } catch {
      return null;
    }
  },
};
