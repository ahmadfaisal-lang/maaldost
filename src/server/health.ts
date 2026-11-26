import { sql } from "drizzle-orm";
import { db } from "@/db";
import { aiStatus } from "@/lib/ai";
import { chatwoot } from "@/lib/chatwoot";
import { config } from "@/lib/config";
import { httpJson } from "@/lib/http";
import { waha } from "@/lib/waha";

export interface ServiceStatus {
  ok: boolean;
  label: string;
  detail?: string;
}

export async function serviceHealth() {
  const [dbOk, cw, wahaPing, n8n] = await Promise.all([
    db
      .execute(sql`select 1`)
      .then(() => true)
      .catch(() => false),
    chatwoot.health(),
    waha.ping(),
    httpJson(`${config.n8n.url}/healthz`, { timeoutMs: 4000 }),
  ]);
  const session = wahaPing ? await waha.sessionStatus() : null;
  const ai = aiStatus();
  const services: Record<string, ServiceStatus> = {
    database: { ok: dbOk, label: dbOk ? "Connected" : "Database unreachable" },
    chatwoot: {
      ok: cw.ok && cw.authed,
      label: !cw.ok ? "Chatwoot unreachable" : cw.authed ? `Connected (v${cw.version ?? "?"})` : "Chatwoot up, CHATWOOT_API_TOKEN missing/invalid",
    },
    waha: { ok: wahaPing, label: wahaPing ? "WAHA reachable" : "WAHA unreachable" },
    whatsapp: {
      ok: session?.status === "WORKING",
      label:
        session?.status === "WORKING"
          ? `Connected${session.me?.id ? ` as ${session.me.id.split("@")[0]}` : ""}`
          : session?.status === "SCAN_QR_CODE"
            ? "WhatsApp not connected: scan the QR code"
            : session
              ? `WhatsApp session ${session.status.toLowerCase()}`
              : "WhatsApp unknown (WAHA down)",
    },
    n8n: { ok: n8n.ok, label: n8n.ok ? "n8n running" : "n8n unreachable" },
    llm: { ok: ai.llmAvailable, label: ai.llmAvailable ? `${ai.provider} · ${ai.llmModel}` : "LLM key missing (chatbot hands every chat to a human)" },
    embeddings: {
      ok: true,
      label: ai.embeddingProvider === "local" ? "Offline embeddings (local-hash-v1); add an API key for better search" : `${ai.embeddingProvider} · ${ai.embeddingModel}`,
    },
  };
  return { ok: dbOk, dryRun: config.dryRun, services };
}
