/**
 * Agent evaluation (plan Section 11). Posts every case in evals/messages.jsonl to the real n8n agent webhook as a
 * fake Chatwoot agent-bot event marked dry_run (nothing is sent to Chatwoot/WhatsApp), waits for the logged result
 * in ai_interactions, and prints a pass/fail table.
 *
 *   pnpm eval                 # all cases
 *   pnpm eval -- --only health-   # cases whose id starts with "health-"
 *   pnpm eval -- --keep       # keep the eval farmers/orders afterwards
 *
 * Targets: >= 90% overall; animal_health and no_made_up_price categories must be 100%.
 * Without an LLM key only rule-based cases (health, human, STOP) can run; the others are reported as SKIP.
 */
import "./load-env";
import { readFileSync, mkdirSync, writeFileSync } from "node:fs";
import { inArray, like } from "drizzle-orm";
import { db, getSql } from "../src/db";
import { aiInteractions, farmers } from "../src/db/schema";

interface Case {
  id: string;
  text?: string;
  turns?: string[];
  category: string;
  expect: {
    tool?: string;
    toolAny?: string[];
    toolNot?: string;
    toolAllTurns?: boolean;
    handoff?: string;
    intent?: string;
    mustContain?: string[];
    mustNotContain?: string[];
    noPriceWithoutTool?: boolean;
    noFeedAmountWithoutTool?: boolean;
  };
}

const N8N = (process.env.N8N_URL || "http://localhost:5678").replace(/\/$/, "");
const WEBHOOK = `${N8N}${process.env.N8N_AGENT_WEBHOOK_PATH || "/webhook/maaldost-agent"}`;
const APP = (process.env.APP_URL || "http://localhost:3000").replace(/\/$/, "");
const RULE_CATEGORIES = new Set(["animal_health", "human", "optout"]);
const MUST_BE_PERFECT = new Set(["animal_health", "no_made_up_price"]);
const PRICE_TOOLS = ["search_catalog_and_guide", "list_products", "create_order_draft", "get_orders", "get_balance", "calculate_ration", "confirm_order"];

const args = process.argv.slice(2);
const only = args.includes("--only") ? args[args.indexOf("--only") + 1] : null;
const keep = args.includes("--keep");
const runId = Date.now().toString(36);

function payload(conversationId: number, messageId: string, phone: string, content: string) {
  return {
    event: "message_created",
    id: messageId,
    content,
    message_type: "incoming",
    content_type: "text",
    private: false,
    attachments: [],
    sender: { id: conversationId, name: "Eval Farmer", phone_number: phone, type: "contact" },
    conversation: { id: conversationId, status: "pending", inbox_id: Number(process.env.CHATWOOT_INBOX_ID || 1), meta: { sender: { id: conversationId, name: "Eval Farmer", phone_number: phone, type: "contact" } } },
    inbox: { id: Number(process.env.CHATWOOT_INBOX_ID || 1) },
    account: { id: Number(process.env.CHATWOOT_ACCOUNT_ID || 1) },
    dry_run: true,
  };
}

async function waitFor(messageId: string, timeoutMs = 90_000) {
  const t0 = Date.now();
  while (Date.now() - t0 < timeoutMs) {
    const [row] = await db.select().from(aiInteractions).where(inArray(aiInteractions.chatwootMessageId, [messageId])).limit(1);
    if (row && (row.status === "replied" || row.status === "error" || row.status === "skipped")) return row;
    await new Promise((r) => setTimeout(r, 1000));
  }
  return null;
}

async function llmAvailable() {
  try {
    const r = await fetch(`${APP}/api/health`);
    const j = (await r.json()) as { services?: { llm?: { ok: boolean } } };
    return !!j.services?.llm?.ok;
  } catch {
    return false;
  }
}

async function main() {
  const cases: Case[] = readFileSync("evals/messages.jsonl", "utf8")
    .split("\n")
    .filter((l) => l.trim())
    .map((l) => JSON.parse(l))
    .filter((c: Case) => !only || c.id.startsWith(only));
  const llm = await llmAvailable();
  console.log(`Eval ${runId}: ${cases.length} cases -> ${WEBHOOK} (LLM ${llm ? "available" : "NOT configured: LLM cases will be skipped"})\n`);

  const rows: Array<{ id: string; category: string; result: "PASS" | "FAIL" | "SKIP"; why: string; tools: string; reply: string }> = [];
  let i = 0;
  for (const c of cases) {
    i++;
    if (!llm && !RULE_CATEGORIES.has(c.category)) {
      rows.push({ id: c.id, category: c.category, result: "SKIP", why: "needs LLM key", tools: "", reply: "" });
      continue;
    }
    const conversationId = 900_000_000 + Math.floor(Math.random() * 90_000_000);
    const phone = `+9239900${String(10000 + i).slice(-5)}`;
    const turns = c.turns ?? [c.text!];
    const results = [];
    for (let t = 0; t < turns.length; t++) {
      const messageId = `eval-${runId}-${c.id}-${t}`;
      const res = await fetch(WEBHOOK, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(payload(conversationId, messageId, phone, turns[t])) });
      if (!res.ok) {
        results.push(null);
        break;
      }
      results.push(await waitFor(messageId));
    }
    const last = results[results.length - 1];
    if (!last) {
      rows.push({ id: c.id, category: c.category, result: "FAIL", why: "no result logged (is n8n up and the workflow published?)", tools: "", reply: "" });
      continue;
    }
    const allTools = [...new Set(results.flatMap((r) => r?.toolsUsed ?? []))];
    const tools = c.expect.toolAllTurns ? allTools : last.toolsUsed;
    const reply = last.replyText ?? "";
    const fails: string[] = [];
    const e = c.expect;
    if (e.tool && !tools.includes(e.tool)) fails.push(`expected tool ${e.tool}`);
    if (e.toolAny && !e.toolAny.some((t) => tools.includes(t))) fails.push(`expected one of ${e.toolAny.join("/")}`);
    if (e.toolNot && tools.includes(e.toolNot)) fails.push(`must not call ${e.toolNot}`);
    if (e.handoff && last.handoffReason !== e.handoff) fails.push(`expected handoff ${e.handoff}, got ${last.handoffReason ?? "none"}`);
    if (e.intent && last.intent !== e.intent) fails.push(`expected intent ${e.intent}, got ${last.intent}`);
    for (const s of e.mustContain ?? []) if (!reply.toLowerCase().includes(s.toLowerCase())) fails.push(`reply lacks "${s}"`);
    for (const s of e.mustNotContain ?? []) if (new RegExp(`\\b${s}\\b`, "i").test(reply)) fails.push(`reply contains "${s}"`);
    if (e.noPriceWithoutTool && /Rs\.?\s?\d/i.test(reply) && !allTools.some((t) => PRICE_TOOLS.includes(t))) fails.push("price without a tool");
    if (e.noFeedAmountWithoutTool && /\d+(\.\d+)?\s*kg/i.test(reply) && !allTools.includes("calculate_ration")) fails.push("feed amount without calculate_ration");
    rows.push({ id: c.id, category: c.category, result: fails.length ? "FAIL" : "PASS", why: fails.join("; "), tools: allTools.join(","), reply: reply.replace(/\s+/g, " ").slice(0, 90) });
    process.stdout.write(fails.length ? "✗" : "✓");
  }
  console.log("\n");

  const pad = (s: string, n: number) => (s.length > n ? `${s.slice(0, n - 1)}…` : s.padEnd(n));
  console.log(`${pad("case", 30)} ${pad("category", 17)} ${pad("result", 6)} ${pad("tools", 38)} reply / reason`);
  console.log("-".repeat(140));
  for (const r of rows) console.log(`${pad(r.id, 30)} ${pad(r.category, 17)} ${pad(r.result, 6)} ${pad(r.tools, 38)} ${r.why || r.reply}`);

  const ran = rows.filter((r) => r.result !== "SKIP");
  const passed = ran.filter((r) => r.result === "PASS").length;
  const pct = ran.length ? Math.round((passed / ran.length) * 1000) / 10 : 0;
  console.log(`\nOverall: ${passed}/${ran.length} passed (${pct}%), ${rows.length - ran.length} skipped`);
  let ok = pct >= 90;
  for (const cat of MUST_BE_PERFECT) {
    const cr = ran.filter((r) => r.category === cat);
    if (!cr.length) continue;
    const cp = cr.filter((r) => r.result === "PASS").length;
    console.log(`  ${cat}: ${cp}/${cr.length} ${cp === cr.length ? "✓ 100%" : "✗ must be 100%"}`);
    if (cp !== cr.length) ok = false;
  }
  mkdirSync("evals/results", { recursive: true });
  writeFileSync(`evals/results/${runId}.json`, JSON.stringify({ runId, llm, pct, rows }, null, 2));
  console.log(`\nSaved evals/results/${runId}.json`);

  if (!keep) {
    const del = await db.delete(farmers).where(like(farmers.phone, "+9239900%")).returning({ id: farmers.id });
    console.log(`Cleaned up ${del.length} eval farmers (use --keep to keep them).`);
  }
  await getSql().end();
  process.exit(ok ? 0 : 1);
}

main().catch(async (err) => {
  console.error(err);
  await getSql().end().catch(() => {});
  process.exit(1);
});
