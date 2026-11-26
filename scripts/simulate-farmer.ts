/**
 * Simulates a farmer writing to the WhatsApp inbox WITHOUT a phone, through Chatwoot's public client API
 * for the API inbox. The message goes Chatwoot -> agent bot -> n8n -> MaalDost API exactly like a real one.
 *   pnpm tsx scripts/simulate-farmer.ts "+923001234567" "binola khal ka rate kya hai?" ["next message" ...]
 * Prints the conversation afterwards (bot replies, private notes, labels, status).
 */
import "./load-env";

const CW = (process.env.CHATWOOT_URL || "http://localhost:3001").replace(/\/$/, "");
const IDENT = process.env.CHATWOOT_INBOX_IDENTIFIER!;
const TOKEN = process.env.CHATWOOT_API_TOKEN!;
const ACCOUNT = process.env.CHATWOOT_ACCOUNT_ID || "1";

async function j(method: string, url: string, body?: unknown, headers: Record<string, string> = {}) {
  const res = await fetch(url, { method, headers: { "content-type": "application/json", ...headers }, body: body ? JSON.stringify(body) : undefined });
  const t = await res.text();
  if (!res.ok) throw new Error(`${method} ${url} -> ${res.status} ${t.slice(0, 200)}`);
  return t ? JSON.parse(t) : null;
}

export async function startConversation(phone: string, name = "Test Farmer") {
  const contact = await j("POST", `${CW}/public/api/v1/inboxes/${IDENT}/contacts`, { name, phone_number: phone, identifier: `${phone.replace("+", "")}@c.us` });
  const conv = await j("POST", `${CW}/public/api/v1/inboxes/${IDENT}/contacts/${contact.source_id}/conversations`, {});
  return { sourceId: contact.source_id as string, conversationId: conv.id as number };
}

export async function sendAsFarmer(sourceId: string, conversationId: number, content: string) {
  return j("POST", `${CW}/public/api/v1/inboxes/${IDENT}/contacts/${sourceId}/conversations/${conversationId}/messages`, { content });
}

export async function conversationState(conversationId: number) {
  const h = { api_access_token: TOKEN };
  const conv = await j("GET", `${CW}/api/v1/accounts/${ACCOUNT}/conversations/${conversationId}`, undefined, h);
  const msgs = await j("GET", `${CW}/api/v1/accounts/${ACCOUNT}/conversations/${conversationId}/messages`, undefined, h);
  return { status: conv.status as string, labels: conv.labels as string[], messages: (msgs.payload as any[]).map((m) => ({ type: m.message_type, private: m.private, sender: m.sender?.type ?? m.sender_type, content: m.content })) };
}

async function main() {
  const [phone, ...texts] = process.argv.slice(2);
  if (!phone || !texts.length) throw new Error('usage: pnpm tsx scripts/simulate-farmer.ts "+923001234567" "message" ["message"...]');
  const { sourceId, conversationId } = await startConversation(phone);
  console.log(`conversation #${conversationId}`);
  for (const t of texts) {
    await sendAsFarmer(sourceId, conversationId, t);
    console.log(`farmer: ${t}`);
    await new Promise((r) => setTimeout(r, Number(process.env.SIM_WAIT_MS || 12000)));
  }
  const s = await conversationState(conversationId);
  console.log(`\nstatus=${s.status} labels=${JSON.stringify(s.labels)}`);
  for (const m of s.messages) {
    const who = m.type === 0 ? "farmer" : m.private ? "note  " : m.type === 1 ? "bot   " : "system";
    console.log(`${who}: ${String(m.content ?? "").replace(/\n/g, " ⏎ ")}`);
  }
}

if (process.argv[1]?.endsWith("simulate-farmer.ts")) main().catch((e) => { console.error(e.message); process.exit(1); });
