/**
 * Idempotent Chatwoot setup (plan Section 7.1). Needs CHATWOOT_API_TOKEN (run scripts/bootstrap-chatwoot.sh first).
 * Creates: API inbox "WhatsApp (WAHA)", Agent Bot "MaalDost AI" -> n8n webhook, connects them, creates labels.
 * Writes CHATWOOT_INBOX_ID, CHATWOOT_INBOX_IDENTIFIER and CHATWOOT_BOT_TOKEN into .env and links the dealer row.
 */
import "./load-env";
import { setEnvValues } from "./env-file";

const URL_ = (process.env.CHATWOOT_URL || "http://localhost:3001").replace(/\/$/, "");
const ACCOUNT = Number(process.env.CHATWOOT_ACCOUNT_ID || 1);
const TOKEN = process.env.CHATWOOT_API_TOKEN || "";
const N8N_INTERNAL = process.env.N8N_INTERNAL_URL || "http://n8n:5678";
const HOOK_PATH = process.env.N8N_AGENT_WEBHOOK_PATH || "/webhook/maaldost-agent";
const SECRET = process.env.CHATWOOT_WEBHOOK_SECRET || "";
const INBOX_NAME = "WhatsApp (WAHA)";
const BOT_NAME = "MaalDost AI";
const LABELS: Array<[string, string, string]> = [
  ["ai-handled", "Answered by the MaalDost bot", "#1E4D3A"],
  ["needs-human", "Waiting for a staff member", "#D97706"],
  ["animal-health", "Possible sick animal: vet / human only", "#B91C1C"],
  ["order", "Order placed or being placed", "#2563EB"],
  ["payment", "Payment proof / payment question", "#7C3AED"],
  ["complaint", "Complaint", "#DB2777"],
];

async function cw<T = any>(method: string, p: string, body?: unknown): Promise<T> {
  const res = await fetch(`${URL_}/api/v1/accounts/${ACCOUNT}${p}`, {
    method,
    headers: { "content-type": "application/json", api_access_token: TOKEN },
    body: body ? JSON.stringify(body) : undefined,
  });
  const text = await res.text();
  if (!res.ok) throw new Error(`${method} ${p} -> ${res.status} ${text.slice(0, 300)}`);
  return (text ? JSON.parse(text) : null) as T;
}

async function main() {
  if (!TOKEN) throw new Error("CHATWOOT_API_TOKEN missing. Run: bash scripts/bootstrap-chatwoot.sh");

  // 1. inbox
  const inboxes = await cw<{ payload: any[] }>("GET", "/inboxes");
  let inbox = inboxes.payload.find((i) => i.name === INBOX_NAME);
  if (!inbox) {
    inbox = await cw("POST", "/inboxes", { name: INBOX_NAME, channel: { type: "api", webhook_url: "" } });
    console.log(`✓ created inbox #${inbox.id}`);
  } else console.log(`• inbox exists #${inbox.id}`);
  const identifier = inbox.inbox_identifier ?? inbox.channel?.identifier ?? "";

  // 2. agent bot
  const outgoing = `${N8N_INTERNAL}${HOOK_PATH}${SECRET ? `?secret=${encodeURIComponent(SECRET)}` : ""}`;
  const bots = await cw<any[]>("GET", "/agent_bots");
  let bot = bots.find((b) => b.name === BOT_NAME);
  if (!bot) {
    bot = await cw("POST", "/agent_bots", { name: BOT_NAME, description: "MaalDost WhatsApp assistant (n8n AI Agent)", outgoing_url: outgoing });
    console.log(`✓ created agent bot #${bot.id}`);
  } else if (bot.outgoing_url !== outgoing) {
    bot = await cw("PATCH", `/agent_bots/${bot.id}`, { outgoing_url: outgoing });
    console.log(`✓ updated agent bot #${bot.id} outgoing url`);
  } else console.log(`• agent bot exists #${bot.id}`);
  let botToken: string = bot.access_token ?? "";
  if (!botToken) {
    const full = await cw("GET", `/agent_bots/${bot.id}`);
    botToken = full.access_token ?? "";
  }

  // 3. connect bot to inbox
  await cw("POST", `/inboxes/${inbox.id}/set_agent_bot`, { agent_bot: bot.id });
  console.log(`✓ agent bot connected to inbox (new conversations start as "pending")`);

  // 4. labels
  const labels = await cw<{ payload: any[] }>("GET", "/labels");
  for (const [title, description, color] of LABELS) {
    if (labels.payload.some((l) => l.title === title)) continue;
    await cw("POST", "/labels", { title, description, color, show_on_sidebar: true });
    console.log(`✓ label ${title}`);
  }

  // 5. .env + dealer row
  setEnvValues({ CHATWOOT_INBOX_ID: inbox.id, CHATWOOT_INBOX_IDENTIFIER: identifier, ...(botToken ? { CHATWOOT_BOT_TOKEN: botToken } : {}) });
  try {
    const { connectDb, disconnectDb } = await import("../server/db/connect");
    const { DealerModel } = await import("../server/db/models");
    const { getDefaultDealerId } = await import("../server/services/dealers");
    await connectDb();
    const dealerId = await getDefaultDealerId();
    if (dealerId) await DealerModel.updateOne({ _id: dealerId }, { $set: { chatwootInboxId: inbox.id, chatwootAccountId: ACCOUNT } });
    await disconnectDb();
  } catch (err) {
    console.warn("(could not link dealer row: run pnpm seed first)", (err as Error).message);
  }

  console.log(`
CHATWOOT_INBOX_ID=${inbox.id}
CHATWOOT_INBOX_IDENTIFIER=${identifier}
CHATWOOT_BOT_TOKEN=${botToken ? `${botToken.slice(0, 4)}… (written to .env)` : "(not returned: copy it from Chatwoot → Settings → Bots)"}
Agent bot outgoing URL: ${outgoing}
✓ .env updated. Restart n8n and web so they pick up the bot token: docker compose up -d n8n web`);
}

main().catch((err) => {
  console.error("✗ setup-chatwoot failed:", err.message);
  process.exit(1);
});
