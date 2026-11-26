/**
 * Chatwoot application API client. Base: {CHATWOOT_URL}/api/v1/accounts/{accountId}, header api_access_token.
 * Paths checked against the running Chatwoot (see docs/DECISIONS.md).
 */
import { config } from "./config";
import { httpJson, type HttpResult } from "./http";

type Token = "api" | "bot";

function base() {
  return `${config.chatwoot.url}/api/v1/accounts/${config.chatwoot.accountId}`;
}

async function cw<T = unknown>(path: string, init: RequestInit & { token?: Token } = {}): Promise<HttpResult<T>> {
  const token = init.token === "bot" ? config.chatwoot.botToken || config.chatwoot.apiToken : config.chatwoot.apiToken;
  if (!token) return { ok: false, status: 0, data: null, error: "Chatwoot token missing" };
  return httpJson<T>(`${base()}${path}`, {
    ...init,
    headers: { "content-type": "application/json", api_access_token: token, ...(init.headers ?? {}) },
  });
}

export interface CwMessage {
  id: number;
  content: string | null;
  message_type: number | string;
  private: boolean;
  created_at: number;
  sender?: { id: number; type?: string; name?: string } | null;
  sender_type?: string | null;
}

export const chatwoot = {
  async health() {
    const r = await httpJson<{ version?: string }>(`${config.chatwoot.url}/api`, { timeoutMs: 4000 });
    if (!r.ok) return { ok: false, version: null, authed: false, error: r.error };
    let authed = false;
    if (config.chatwoot.apiToken) {
      const p = await httpJson(`${config.chatwoot.url}/api/v1/profile`, {
        headers: { api_access_token: config.chatwoot.apiToken },
        timeoutMs: 4000,
      });
      authed = p.ok;
    }
    return { ok: true, version: r.data?.version ?? null, authed };
  },

  /** Outgoing reply (as the bot when a bot token is configured). */
  sendMessage(conversationId: number, content: string, opts: { private?: boolean; token?: Token } = {}) {
    return cw<CwMessage>(`/conversations/${conversationId}/messages`, {
      method: "POST",
      token: opts.token ?? (opts.private ? "api" : "bot"),
      body: JSON.stringify({ content, message_type: "outgoing", private: !!opts.private }),
    });
  },

  privateNote(conversationId: number, content: string) {
    return this.sendMessage(conversationId, content, { private: true, token: "api" });
  },

  toggleStatus(conversationId: number, status: "open" | "resolved" | "pending" | "snoozed") {
    return cw(`/conversations/${conversationId}/toggle_status`, {
      method: "POST",
      body: JSON.stringify({ status }),
    });
  },

  async getLabels(conversationId: number): Promise<string[]> {
    const r = await cw<{ payload: string[] }>(`/conversations/${conversationId}/labels`);
    return r.ok && r.data?.payload ? r.data.payload : [];
  },

  /** Adds labels (Chatwoot's endpoint replaces the set, so we merge first). */
  async addLabels(conversationId: number, labels: string[]) {
    const existing = await this.getLabels(conversationId);
    const merged = [...new Set([...existing, ...labels])];
    return cw(`/conversations/${conversationId}/labels`, { method: "POST", body: JSON.stringify({ labels: merged }) });
  },

  assign(conversationId: number, target: { assigneeId?: number; teamId?: number }) {
    return cw(`/conversations/${conversationId}/assignments`, {
      method: "POST",
      body: JSON.stringify({ assignee_id: target.assigneeId, team_id: target.teamId }),
    });
  },

  getConversation(conversationId: number) {
    return cw<{ id: number; status: string; meta?: { sender?: { id: number; phone_number?: string } } }>(
      `/conversations/${conversationId}`,
    );
  },

  async listMessages(conversationId: number): Promise<CwMessage[]> {
    const r = await cw<{ payload: CwMessage[] }>(`/conversations/${conversationId}/messages`);
    return r.ok && r.data?.payload ? r.data.payload : [];
  },

  updateContact(contactId: number, data: { name?: string; custom_attributes?: Record<string, unknown> }) {
    return cw(`/contacts/${contactId}`, { method: "PUT", body: JSON.stringify(data) });
  },

  async findContactByPhone(phone: string) {
    const r = await cw<{ payload: Array<{ id: number; phone_number?: string; identifier?: string }> }>(
      `/contacts/search?q=${encodeURIComponent(phone)}`,
    );
    return r.ok ? (r.data?.payload?.find((c) => c.phone_number === phone) ?? r.data?.payload?.[0] ?? null) : null;
  },

  async contactConversations(contactId: number) {
    const r = await cw<{ payload: Array<{ id: number; inbox_id: number; status: string; last_activity_at: number }> }>(
      `/contacts/${contactId}/conversations`,
    );
    return r.ok ? (r.data?.payload ?? []) : [];
  },

  async contactInboxSourceId(contactId: number, inboxId: number): Promise<string | null> {
    const r = await cw<{ payload: { contact_inboxes?: Array<{ source_id: string; inbox: { id: number } }> } }>(
      `/contacts/${contactId}`,
    );
    const ci = r.data?.payload?.contact_inboxes?.find((x) => x.inbox?.id === inboxId);
    return ci?.source_id ?? null;
  },

  createConversation(p: { sourceId: string; inboxId: number; contactId: number; status?: "open" | "pending"; message?: string }) {
    return cw<{ id: number }>(`/conversations`, {
      method: "POST",
      body: JSON.stringify({
        source_id: p.sourceId,
        inbox_id: p.inboxId,
        contact_id: p.contactId,
        status: p.status ?? "pending",
        ...(p.message ? { message: { content: p.message } } : {}),
      }),
    });
  },

  conversationUrl(conversationId: number | null | undefined) {
    if (!conversationId) return null;
    return `${config.chatwoot.publicUrl}/app/accounts/${config.chatwoot.accountId}/conversations/${conversationId}`;
  },
};
