/**
 * WAHA setup (plan Section 7.1): create/start session WAHA_SESSION and configure WAHA's built-in
 * Chatwoot app for it (Plan A). Idempotent. Then scan the QR from /settings/whatsapp.
 */
import "./load-env";

const WAHA = (process.env.WAHA_URL || "http://localhost:3002").replace(/\/$/, "");
const KEY = process.env.WAHA_API_KEY || "";
const SESSION = process.env.WAHA_SESSION || "default";
const APP_ID = `maaldost-chatwoot-${SESSION}`;
const CHATWOOT_FOR_WAHA = process.env.CHATWOOT_INTERNAL_URL || "http://chatwoot:3000";

async function waha<T = any>(method: string, p: string, body?: unknown): Promise<{ status: number; data: T }> {
  const res = await fetch(`${WAHA}${p}`, {
    method,
    headers: { "content-type": "application/json", "X-Api-Key": KEY },
    body: body ? JSON.stringify(body) : undefined,
  });
  const text = await res.text();
  let data: any = text;
  try {
    data = text ? JSON.parse(text) : null;
  } catch {}
  if (!res.ok && res.status !== 404) throw new Error(`${method} ${p} -> ${res.status} ${text.slice(0, 300)}`);
  return { status: res.status, data };
}

async function main() {
  const need = ["CHATWOOT_API_TOKEN", "CHATWOOT_INBOX_ID", "CHATWOOT_INBOX_IDENTIFIER"].filter((k) => !process.env[k]);
  if (need.length) throw new Error(`Missing ${need.join(", ")}. Run bash scripts/bootstrap-chatwoot.sh and pnpm setup:chatwoot first.`);

  const chatwootApp = {
    id: APP_ID,
    session: SESSION,
    app: "chatwoot",
    enabled: true,
    config: {
      url: CHATWOOT_FOR_WAHA,
      accountId: Number(process.env.CHATWOOT_ACCOUNT_ID || 1),
      accountToken: process.env.CHATWOOT_API_TOKEN,
      inboxId: Number(process.env.CHATWOOT_INBOX_ID),
      inboxIdentifier: process.env.CHATWOOT_INBOX_IDENTIFIER,
      locale: "en-US",
      linkPreview: "OFF",
      // conversations the app reuses; a resolved chat starts a new (pending) conversation, so the bot answers again
      conversations: { sort: "activity_newest", status: ["open", "pending"], markAsRead: true },
    },
  };

  // 1. session
  const s = await waha("GET", `/api/sessions/${SESSION}`);
  if (s.status === 404) {
    await waha("POST", "/api/sessions", { name: SESSION, start: true, config: { metadata: { app: "maaldost" } } });
    console.log(`✓ created and started session "${SESSION}"`);
  } else {
    console.log(`• session "${SESSION}" exists (${s.data?.status})`);
    if (s.data?.status === "STOPPED" || s.data?.status === "FAILED") {
      await waha("POST", `/api/sessions/${SESSION}/start`);
      console.log("✓ session started");
    }
  }

  // 2. chatwoot app
  const apps = await waha<any[]>("GET", `/api/apps?session=${SESSION}`);
  const existing = (apps.data ?? []).find((a) => a.app === "chatwoot");
  if (existing) {
    await waha("PUT", `/api/apps/${existing.id}`, { ...chatwootApp, id: existing.id });
    console.log(`✓ updated WAHA Chatwoot app "${existing.id}"`);
  } else {
    await waha("POST", "/api/apps", chatwootApp);
    console.log(`✓ created WAHA Chatwoot app "${APP_ID}"`);
  }

  // 3. point the Chatwoot inbox webhook at WAHA, so replies written in Chatwoot (by the bot or staff) reach WhatsApp.
  //    Path verified in the running WAHA: POST /webhooks/chatwoot/{session}/{appId}
  const appId = existing?.id ?? APP_ID;
  const wahaInternal = process.env.WAHA_INTERNAL_URL || "http://waha:3000";
  const webhookUrl = `${wahaInternal}/webhooks/chatwoot/${SESSION}/${appId}`;
  const cwUrl = (process.env.CHATWOOT_URL || "http://localhost:3001").replace(/\/$/, "");
  const res = await fetch(`${cwUrl}/api/v1/accounts/${process.env.CHATWOOT_ACCOUNT_ID || 1}/inboxes/${process.env.CHATWOOT_INBOX_ID}`, {
    method: "PATCH",
    headers: { "content-type": "application/json", api_access_token: process.env.CHATWOOT_API_TOKEN! },
    body: JSON.stringify({ channel: { webhook_url: webhookUrl } }),
  });
  if (!res.ok) throw new Error(`could not set the Chatwoot inbox webhook: ${res.status} ${(await res.text()).slice(0, 200)}`);
  console.log(`✓ Chatwoot inbox webhook -> ${webhookUrl}`);

  // 4. status
  await new Promise((r) => setTimeout(r, 2000));
  const after = await waha("GET", `/api/sessions/${SESSION}`);
  const appUrl = (process.env.APP_URL || "http://localhost:3000").replace(/\/$/, "");
  console.log(`
Session status: ${after.data?.status}
Scan the QR with the shop's spare WhatsApp phone (Settings → Linked devices → Link a device):
  • MaalDost dashboard: ${appUrl}/settings/whatsapp
  • WAHA dashboard:     http://localhost:${process.env.WAHA_PORT || 3002}/dashboard (user ${process.env.WAHA_DASHBOARD_USERNAME || "admin"})`);
}

main().catch((err) => {
  console.error("✗ setup-waha failed:", err.message);
  process.exit(1);
});
