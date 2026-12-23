/**
 * Generates the importable n8n workflow JSON files in n8n/workflows/ (plan Section 8).
 * Node types and versions were checked against the running n8n (2.48.8) with `n8n export:nodes`.
 * The agent prompt is read from docs/agent-prompt.md. The chat-model node follows LLM_PROVIDER.
 *
 *   pnpm tsx scripts/build-n8n-workflows.ts
 */
import "./load-env";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import { createHash } from "node:crypto";

const OUT = path.resolve("n8n/workflows");
const PROVIDER = process.env.LLM_PROVIDER === "openai" ? "openai" : "google";
const LLM_MODEL = process.env.LLM_MODEL || (PROVIDER === "openai" ? "gpt-5.4-mini" : "gemini-flash-latest");

export const CREDS = {
  gemini: { id: "mdGeminiCred0001", name: "MaalDost Gemini" },
  openai: { id: "mdOpenAiCred0001", name: "MaalDost OpenAI" },
  postgres: { id: "mdPostgresCred01", name: "MaalDost n8n Postgres (chat memory)" },
};

// deterministic ids so re-generating gives a stable diff
const uid = (seed: string) => {
  const h = createHash("sha1").update(seed).digest("hex");
  return `${h.slice(0, 8)}-${h.slice(8, 12)}-4${h.slice(13, 16)}-a${h.slice(17, 20)}-${h.slice(20, 32)}`;
};

type Node = Record<string, unknown> & { name: string; type: string; position: [number, number] };
type Conn = Record<string, Record<string, Array<Array<{ node: string; type: string; index: number }>>>>;

class WF {
  nodes: Node[] = [];
  connections: Conn = {};
  constructor(
    public id: string,
    public name: string,
  ) {}
  add(n: Omit<Node, "id"> & { id?: string }) {
    const node = { id: uid(`${this.id}:${n.name}`), ...n } as unknown as Node;
    this.nodes.push(node);
    return node.name;
  }
  /** from[output] -> to */
  link(from: string, to: string, output = 0, type = "main") {
    this.connections[from] ??= {};
    this.connections[from][type] ??= [];
    while (this.connections[from][type].length <= output) this.connections[from][type].push([]);
    this.connections[from][type][output].push({ node: to, type, index: 0 });
  }
  chain(...names: string[]) {
    for (let i = 0; i < names.length - 1; i++) this.link(names[i], names[i + 1]);
  }
  toJSON() {
    return {
      id: this.id,
      name: this.name,
      active: false,
      nodes: this.nodes,
      connections: this.connections,
      settings: { executionOrder: "v1", timezone: process.env.TZ || "Asia/Karachi", saveManualExecutions: true, saveExecutionProgress: true },
      pinData: {},
      meta: { templateCredsSetupCompleted: true, generatedBy: "scripts/build-n8n-workflows.ts" },
      tags: [],
    };
  }
}

const API = "{{ $env.MAALDOST_API_URL }}";
const KEY_HEADER = { parameters: [{ name: "x-internal-key", value: "={{ $env.INTERNAL_API_KEY }}" }] };

function api(name: string, method: "GET" | "POST" | "PATCH", urlPath: string, jsonBody: string | null, position: [number, number], extra: Record<string, unknown> = {}): Omit<Node, "id"> {
  return {
    name,
    type: "n8n-nodes-base.httpRequest",
    typeVersion: 4.2,
    position,
    parameters: {
      method,
      url: `=${API}${urlPath}`,
      sendHeaders: true,
      headerParameters: KEY_HEADER,
      ...(jsonBody ? { sendBody: true, specifyBody: "json", jsonBody } : {}),
      options: { response: { response: { neverError: true } }, timeout: 60000 },
    },
    ...extra,
  };
}

function webhook(name: string, pathName: string, position: [number, number]): Omit<Node, "id"> {
  return {
    name,
    type: "n8n-nodes-base.webhook",
    typeVersion: 2,
    position,
    webhookId: uid(`webhook:${pathName}`),
    parameters: { httpMethod: "POST", path: pathName, responseMode: "onReceived", options: {} },
  };
}

type Cond = { left: string; op: "equals" | "notEquals" | "true" | "false" | "notEmpty" | "exists"; right?: string; type?: "string" | "boolean" | "number" };
function ifNode(name: string, conds: Cond[], position: [number, number], combinator: "and" | "or" = "and"): Omit<Node, "id"> {
  return {
    name,
    type: "n8n-nodes-base.if",
    typeVersion: 2.2,
    position,
    parameters: {
      conditions: {
        options: { caseSensitive: true, leftValue: "", typeValidation: "loose", version: 2 },
        conditions: conds.map((c, i) => ({
          id: uid(`${name}:${i}`),
          leftValue: c.left,
          rightValue: c.right ?? "",
          operator:
            c.op === "true" || c.op === "false"
              ? { type: "boolean", operation: c.op, singleValue: true }
              : c.op === "notEmpty" || c.op === "exists"
                ? { type: c.type ?? "string", operation: c.op, singleValue: true }
                : { type: c.type ?? "string", operation: c.op },
        })),
        combinator,
      },
      looseTypeValidation: true,
      options: {},
    },
  };
}

function code(name: string, jsCode: string, position: [number, number], extra: Record<string, unknown> = {}): Omit<Node, "id"> {
  return { name, type: "n8n-nodes-base.code", typeVersion: 2, position, parameters: { jsCode }, ...extra };
}

function noop(name: string, position: [number, number]): Omit<Node, "id"> {
  return { name, type: "n8n-nodes-base.noOp", typeVersion: 1, position, parameters: {} };
}

function schedule(name: string, rule: Record<string, unknown>, position: [number, number]): Omit<Node, "id"> {
  return { name, type: "n8n-nodes-base.scheduleTrigger", typeVersion: 1.2, position, parameters: { rule: { interval: [rule] } } };
}

function randomWait(name: string, position: [number, number], wfId: string): Omit<Node, "id"> {
  return {
    name,
    type: "n8n-nodes-base.wait",
    typeVersion: 1.1,
    position,
    webhookId: uid(`wait:${wfId}:${name}`),
    parameters: {
      amount: "={{ (() => { const min = Number($env.OUTBOUND_MIN_GAP_SECONDS || 20); const max = Number($env.OUTBOUND_MAX_GAP_SECONDS || 60); return Math.round(min + Math.random() * (max - min)); })() }}",
      unit: "seconds",
    },
  };
}

/** "Run now" from the n8n editor and from the CLI (`n8n execute --id=...`), both wired to `target`. */
function manualTriggers(wf: WF, target: string, position: [number, number]) {
  wf.add({ name: "Run now (editor)", type: "n8n-nodes-base.manualTrigger", typeVersion: 1, position, parameters: {} });
  wf.add({
    name: "Run now (CLI / other workflow)",
    type: "n8n-nodes-base.executeWorkflowTrigger",
    typeVersion: 1.1,
    position: [position[0], position[1] + 140],
    parameters: { inputSource: "passthrough" },
  });
  wf.link("Run now (editor)", target);
  wf.link("Run now (CLI / other workflow)", target);
}

const keyCheck = (name: string, position: [number, number]) =>
  ifNode(name, [{ left: "={{ $json.headers['x-internal-key'] }}", op: "equals", right: "={{ $env.INTERNAL_API_KEY }}" }], position);

const runStart = (wf: string, trigger: "schedule" | "webhook", position: [number, number], input = "{}") =>
  api(
    "Run start",
    "POST",
    "/api/workflows/runs",
    `={{ JSON.stringify({ name: '${wf}', trigger: ($execution.mode === 'manual' || $execution.mode === 'cli' || $execution.mode === 'integrated') ? 'manual' : '${trigger}', status: 'running', executionId: $execution.id, input: ${input} }) }}`,
    position,
    { executeOnce: true },
  );

const runEnd = (wf: string, position: [number, number], output = "{}", name = "Run end") =>
  api(name, "POST", "/api/workflows/runs", `={{ JSON.stringify({ id: $('Run start').first().json.id, name: '${wf}', status: 'ok', output: ${output} }) }}`, position, { executeOnce: true });

// ------------------------------------------------------------------------------------------------ prompt
function agentPrompt(): string {
  const md = readFileSync(path.resolve("docs/agent-prompt.md"), "utf8");
  const m = /<!-- PROMPT START -->\s*```\n([\s\S]*?)```\s*<!-- PROMPT END -->/.exec(md);
  if (!m) throw new Error("docs/agent-prompt.md: prompt markers not found");
  return (
    "=" +
    m[1]
      .trimEnd()
      .replaceAll("{dealer.name}", "{{ $json.dealer.name }}")
      .replaceAll("{dealer.city}", "{{ $json.dealer.city }}")
      .replaceAll("{dealer.vetName}", "{{ $json.dealer.vetName || 'the vet' }}")
      .replaceAll("{dealer.vetPhone}", "{{ $json.dealer.vetPhone || '' }}")
      .replaceAll("{context_json}", "{{ $json.contextJson }}")
  );
}

// ------------------------------------------------------------------------------------------------ 1. agent
function agentWorkflow() {
  const wf = new WF("mdAgentWorkflow1", "maaldost-agent");
  const P = "$('Preprocess').first().json";
  wf.add(webhook("Chatwoot agent bot", "maaldost-agent", [0, 300]));
  wf.add(
    ifNode(
      "Farmer message?",
      [
        { left: "={{ $json.body.event }}", op: "equals", right: "message_created" },
        { left: "={{ $json.body.message_type }}", op: "equals", right: "incoming" },
        { left: "={{ $json.body.private === true }}", op: "false" },
        { left: "={{ $json.body.conversation?.status ?? 'pending' }}", op: "equals", right: "pending" },
      ],
      [220, 300],
    ),
  );
  wf.add(api("Preprocess", "POST", "/api/agent/inbound", "={{ JSON.stringify($json.body) }}", [440, 200]));
  wf.add(api("Track staff activity", "POST", "/api/agent/inbound", "={{ JSON.stringify($json.body) }}", [440, 460]));
  wf.add({
    name: "Route",
    type: "n8n-nodes-base.switch",
    typeVersion: 3.2,
    position: [660, 200],
    parameters: {
      rules: {
        values: ["agent", "replied", "skip"].map((k) => ({
          conditions: {
            options: { caseSensitive: true, leftValue: "", typeValidation: "loose", version: 2 },
            conditions: [{ id: uid(`route:${k}`), leftValue: "={{ $json.action }}", rightValue: k, operator: { type: "string", operation: "equals" } }],
            combinator: "and",
          },
          renameOutput: true,
          outputKey: k === "agent" ? "AI agent" : k === "replied" ? "Answered by hard rule" : "Skipped",
        })),
      },
      options: { fallbackOutput: 2 },
    },
  });
  wf.add({
    name: "AI Agent",
    type: "@n8n/n8n-nodes-langchain.agent",
    typeVersion: 3.1,
    position: [940, 80],
    onError: "continueErrorOutput",
    parameters: {
      promptType: "define",
      text: "={{ $json.text }}",
      options: { systemMessage: agentPrompt(), maxIterations: 8, returnIntermediateSteps: true, enableStreaming: false },
    },
  });
  if (PROVIDER === "openai") {
    wf.add({
      name: "Chat model",
      type: "@n8n/n8n-nodes-langchain.lmChatOpenAi",
      typeVersion: 1.2,
      position: [700, 420],
      parameters: { model: { __rl: true, value: LLM_MODEL, mode: "id" }, options: {} },
      credentials: { openAiApi: CREDS.openai },
    });
  } else {
    wf.add({
      name: "Chat model",
      type: "@n8n/n8n-nodes-langchain.lmChatGoogleGemini",
      typeVersion: 1,
      position: [700, 420],
      parameters: { modelName: `models/${LLM_MODEL.replace(/^models\//, "")}`, options: { temperature: 0.3, maxOutputTokens: 1024 } },
      credentials: { googlePalmApi: CREDS.gemini },
    });
  }
  wf.add({
    name: "Chat memory",
    type: "@n8n/n8n-nodes-langchain.memoryPostgresChat",
    typeVersion: 1.3,
    position: [840, 420],
    parameters: { sessionIdType: "customKey", sessionKey: `={{ ${P}.sessionKey }}`, tableName: "n8n_chat_histories", contextWindowLength: 12 },
    credentials: { postgres: CREDS.postgres },
  });
  wf.link("Chat model", "AI Agent", 0, "ai_languageModel");
  wf.link("Chat memory", "AI Agent", 0, "ai_memory");

  // ---- tools (HTTP Request Tool -> /api/agent/*). Ids that the LLM must not invent come from Preprocess.
  const tools: Array<{ name: string; desc: string; method: "GET" | "POST" | "PATCH"; url: string; body?: string; query?: Array<[string, string]> }> = [
    {
      name: "search_catalog_and_guide",
      desc: "Search the dealer's products, feeding guide and FAQs (hybrid semantic search, understands Roman Urdu/Urdu/Punjabi). Use for any question about feeds, prices, which product to buy, storage, delivery, payment or shop policy. Answer only from the results.",
      method: "POST",
      url: "/api/agent/search",
      body: `={{ JSON.stringify({ query: $fromAI('query', 'The farmer question as a short search phrase, in the farmer\\'s words', 'string'), limit: 5 }) }}`,
    },
    {
      name: "list_products",
      desc: "List active products with price per bag, bag size and stock. Optional filters (leave empty for all): category (wanda, khal, binola, chokar, mineral_mix, silage, fodder), animal (buffalo, cow, goat, sheep, calf), purpose (milk, fattening, growth, maintenance).",
      method: "GET",
      url: "/api/agent/products",
      query: [
        ["category", "={{ $fromAI('category', 'product category or empty', 'string', '') }}"],
        ["animal", "={{ $fromAI('animal', 'animal or empty', 'string', '') }}"],
        ["purpose", "={{ $fromAI('purpose', 'purpose or empty', 'string', '') }}"],
      ],
    },
    {
      name: "calculate_ration",
      desc: "Deterministic feed calculator using the dealer's ration rules: kg per animal per day, total kg/day, bags per month and monthly cost. The ONLY allowed source of feed amounts. Pass herd lines from what the farmer said, or an empty list to use the saved herd. Its 'say' field is a ready Roman Urdu answer.",
      method: "POST",
      url: "/api/agent/ration",
      body: `={{ JSON.stringify({ farmerId: ${P}.farmerId, herd: $fromAI('herd', 'JSON array of herd lines like [{"species":"buffalo","stage":"milking","count":5,"milkLitres":8}]. species: buffalo|cow|goat|sheep. stage: milking|dry|heifer|calf|fattening. milkLitres per animal per day for milking animals. Use [] to use the saved herd.', 'json', []) }) }}`,
    },
    {
      name: "update_farmer_profile",
      desc: "Save what the farmer told you: name, village, delivery area name, herd lines, and whether they want reorder reminders. Leave a field empty if not mentioned.",
      method: "PATCH",
      url: `/api/agent/farmers/{{ ${P}.farmerId }}`,
      body: `={{ JSON.stringify({ name: $fromAI('name', 'farmer name or empty', 'string', ''), village: $fromAI('village', 'village or empty', 'string', ''), areaName: $fromAI('areaName', 'delivery area name from the dealer areas list, or empty', 'string', ''), herd: $fromAI('herd', 'JSON array of herd lines [{"species","stage","count","milkLitres"}] or []', 'json', []), optInReminders: $fromAI('optInReminders', 'true if the farmer agreed to reorder reminders, false if refused, empty if not discussed', 'string', '') }) }}`,
    },
    {
      name: "create_order_draft",
      desc: "Create or update the farmer's order draft and get the summary with total and delivery date. Show its 'say' text and ask for confirmation. 'missing' lists what to ask for.",
      method: "POST",
      url: "/api/agent/orders/draft",
      body: `={{ JSON.stringify({ farmerId: ${P}.farmerId, conversationId: ${P}.orderConversationId ?? null, items: $fromAI('items', 'JSON array like [{"productName":"Milk Booster Wanda 20% (sample)","qtyBags":10}] using exact product names from search or list results', 'json'), areaName: $fromAI('areaName', 'delivery area name or empty', 'string', ''), address: $fromAI('address', 'address or landmark or empty', 'string', ''), paymentMethod: $fromAI('paymentMethod', 'cash, jazzcash, easypaisa, bank, credit, or empty', 'string', '') }) }}`,
    },
    {
      name: "confirm_order",
      desc: "Confirm the draft order AFTER the farmer clearly said yes (haan/ji/confirm/theek hai) to the summary you showed. The farmer's own latest message is sent as proof. Returns the order code and tracking link.",
      method: "POST",
      url: "/api/agent/orders/{{ $fromAI('orderId', 'orderId returned by create_order_draft', 'string') }}/confirm",
      body: `={{ JSON.stringify({ confirmedText: ${P}.text }) }}`,
    },
    {
      name: "cancel_order",
      desc: "Cancel an order the farmer asked to cancel (only possible before dispatch).",
      method: "POST",
      url: "/api/agent/orders/{{ $fromAI('orderId', 'orderId of the order to cancel', 'string') }}/cancel",
      body: "={{ JSON.stringify({}) }}",
    },
    {
      name: "get_orders",
      desc: "The farmer's recent orders with status, delivery date and tracking link.",
      method: "GET",
      url: "/api/agent/orders",
      query: [["farmerId", `={{ ${P}.farmerId }}`]],
    },
    {
      name: "get_balance",
      desc: "The farmer's credit (udhaar) balance, credit limit and last payment.",
      method: "GET",
      url: `/api/agent/balance/{{ ${P}.farmerId }}`,
    },
    {
      name: "send_ledger_sheet",
      desc: "Send the farmer their full ledger sheet (khaata, hisaab kitaab, statement) as a PDF on WhatsApp: every debit (orders) and credit (payments) with the running balance. Use it whenever they ask for their ledger, khaata, hisaab, statement or list of payments, and again each time they ask. It only sends the sheet of the number that is writing.",
      method: "POST",
      url: "/api/agent/ledger-sheet",
      body: `={{ JSON.stringify({ farmerId: ${P}.farmerId, conversationId: ${P}.conversationId, isGroup: ${P}.isGroup, dryRun: ${P}.dryRun }) }}`,
    },
    {
      name: "request_human",
      desc: "Hand the chat to a staff member (or vet). Use when the farmer asks for a person, complains, has a payment problem, wants a bulk/special price, asks outside feed/orders, any sign of animal illness (reason animal_health), or you are unsure after one try.",
      method: "POST",
      url: "/api/agent/handoff",
      body: `={{ JSON.stringify({ conversationId: ${P}.conversationId, farmerId: ${P}.farmerId, messageId: ${P}.messageId, dryRun: ${P}.dryRun, reason: $fromAI('reason', 'one of: asked_for_human, animal_health, complaint, out_of_scope, low_confidence, payment_issue', 'string'), summary: $fromAI('summary', 'one-line English summary for the staff', 'string') }) }}`,
    },
  ];
  tools.forEach((t, i) => {
    wf.add({
      name: t.name,
      type: "n8n-nodes-base.httpRequestTool",
      typeVersion: 4.2,
      position: [980 + (i % 5) * 150, 420 + Math.floor(i / 5) * 150],
      parameters: {
        toolDescription: t.desc,
        method: t.method,
        url: `=${API}${t.url}`,
        sendHeaders: true,
        headerParameters: KEY_HEADER,
        ...(t.query ? { sendQuery: true, specifyQuery: "keypair", queryParameters: { parameters: t.query.map(([name, value]) => ({ name, value })) } } : {}),
        ...(t.body ? { sendBody: true, specifyBody: "json", jsonBody: t.body } : {}),
        options: { response: { response: { neverError: true } }, timeout: 30000 },
      },
    });
    wf.link(t.name, "AI Agent", 0, "ai_tool");
  });

  wf.add(
    api(
      "Send reply",
      "POST",
      "/api/agent/reply",
      `={{ JSON.stringify({ conversationId: ${P}.conversationId, messageId: ${P}.messageId, text: $json.output, intermediateSteps: $json.intermediateSteps, startedAt: ${P}.startedAt, dryRun: ${P}.dryRun }) }}`,
      [1260, 60],
    ),
  );
  wf.add(
    api(
      "Agent failed: apologise + handoff",
      "POST",
      "/api/agent/fail",
      `={{ JSON.stringify({ conversationId: ${P}.conversationId, messageId: ${P}.messageId, error: String($json.error?.message ?? $json.error ?? 'agent error'), dryRun: ${P}.dryRun }) }}`,
      [1260, 240],
    ),
  );
  wf.add(noop("Answered by hard rule", [940, 260]));
  wf.add(noop("Skipped", [940, 360]));

  wf.link("Chatwoot agent bot", "Farmer message?");
  wf.link("Farmer message?", "Preprocess", 0);
  wf.link("Farmer message?", "Track staff activity", 1);
  wf.link("Preprocess", "Route");
  wf.link("Route", "AI Agent", 0);
  wf.link("Route", "Answered by hard rule", 1);
  wf.link("Route", "Skipped", 2);
  wf.link("AI Agent", "Send reply", 0);
  wf.link("AI Agent", "Agent failed: apologise + handoff", 1);
  return wf;
}

// ------------------------------------------------------------------------------------------------ 2. order-confirmed
function orderConfirmed() {
  const wf = new WF("mdOrderConfirmed", "order-confirmed");
  wf.add(webhook("Order confirmed (from API)", "maaldost-order-confirmed", [0, 200]));
  wf.add(keyCheck("Valid key?", [200, 200]));
  wf.add(runStart("order-confirmed", "webhook", [400, 160], "{ code: $json.body.code }"));
  const B = "$('Order confirmed (from API)').first().json.body";
  wf.add(api("Chatwoot note + label", "POST", "/api/workflows/chatwoot/note", `={{ JSON.stringify({ conversationId: ${B}.conversationId, text: ${B}.noteText, labels: ['order'], dryRun: ${B}.dryRun }) }}`, [600, 160]));
  wf.add(api("WhatsApp alert to staff", "POST", "/api/workflows/staff-alert", `={{ JSON.stringify({ text: ${B}.staffText, numbers: ${B}.staffNumbers, dryRun: ${B}.dryRun }) }}`, [800, 160]));
  wf.add(
    api(
      "Tell farmer (dashboard orders)",
      "POST",
      "/api/workflows/outbound/deliver",
      `={{ JSON.stringify({ farmerId: ${B}.farmerId, conversationId: ${B}.conversationId, kind: 'order_update', text: ${B}.farmerText, skip: !${B}.notifyFarmer, dryRun: ${B}.dryRun }) }}`,
      [1000, 160],
    ),
  );
  wf.add(runEnd("order-confirmed", [1200, 160], `{ code: ${B}.code, staff: $('WhatsApp alert to staff').first().json.sent ?? 0 }`));
  wf.add(noop("Rejected (bad key)", [400, 320]));
  wf.link("Order confirmed (from API)", "Valid key?");
  wf.link("Valid key?", "Run start", 0);
  wf.link("Valid key?", "Rejected (bad key)", 1);
  wf.chain("Run start", "Chatwoot note + label", "WhatsApp alert to staff", "Tell farmer (dashboard orders)", "Run end");
  return wf;
}

// ------------------------------------------------------------------------------------------------ 3. order-status-changed
function orderStatusChanged() {
  const wf = new WF("mdOrderStatusCh1", "order-status-changed");
  wf.add(webhook("Order status changed (from API)", "maaldost-order-status-changed", [0, 200]));
  wf.add(keyCheck("Valid key?", [200, 200]));
  const B = "$('Order status changed (from API)').first().json.body";
  wf.add(runStart("order-status-changed", "webhook", [400, 160], "{ code: $json.body.code, status: $json.body.status }"));
  wf.add(api("Tell farmer", "POST", "/api/workflows/outbound/deliver", `={{ JSON.stringify({ farmerId: ${B}.farmerId, conversationId: ${B}.conversationId, kind: 'order_update', text: ${B}.farmerText, dryRun: ${B}.dryRun }) }}`, [600, 160]));
  wf.add(runEnd("order-status-changed", [800, 160], `{ code: ${B}.code, status: ${B}.status, delivered: $('Tell farmer').first().json.ok }`));
  wf.add(noop("Rejected (bad key)", [400, 320]));
  wf.link("Order status changed (from API)", "Valid key?");
  wf.link("Valid key?", "Run start", 0);
  wf.link("Valid key?", "Rejected (bad key)", 1);
  wf.chain("Run start", "Tell farmer", "Run end");
  return wf;
}

// ------------------------------------------------------------------------------------------------ 4. payment-claimed (+ verified)
function paymentClaimed() {
  const wf = new WF("mdPaymentClaimed", "payment-claimed");
  wf.add(webhook("Payment claimed (from API)", "maaldost-payment-claimed", [0, 120]));
  wf.add(keyCheck("Valid key?", [200, 120]));
  const B = "$('Payment claimed (from API)').first().json.body";
  wf.add(runStart("payment-claimed", "webhook", [400, 80], "{ amount: $json.body.amount, orderCode: $json.body.orderCode }"));
  wf.add(api("Chatwoot note + label payment", "POST", "/api/workflows/chatwoot/note", `={{ JSON.stringify({ conversationId: ${B}.conversationId, text: ${B}.noteText, labels: ${B}.labels ?? ['payment'], dryRun: ${B}.dryRun }) }}`, [600, 80]));
  wf.add(runEnd("payment-claimed", [800, 80], `{ amount: ${B}.amount, orderCode: ${B}.orderCode }`));
  wf.add(noop("Rejected (bad key)", [400, 220]));
  wf.link("Payment claimed (from API)", "Valid key?");
  wf.link("Valid key?", "Run start", 0);
  wf.link("Valid key?", "Rejected (bad key)", 1);
  wf.chain("Run start", "Chatwoot note + label payment", "Run end");

  // staff verified it in the dashboard -> thank the farmer (ledger credit already written by the API)
  wf.add(webhook("Payment verified (from API)", "maaldost-payment-verified", [0, 400]));
  wf.add(keyCheck("Valid key (verified)?", [200, 400]));
  const V = "$('Payment verified (from API)').first().json.body";
  wf.add({ ...api("Run start (verified)", "POST", "/api/workflows/runs", `={{ JSON.stringify({ name: 'payment-verified', trigger: 'webhook', status: 'running', executionId: $execution.id, input: { amount: $json.body.amount } }) }}`, [400, 360]), executeOnce: true });
  wf.add(api("Thank farmer", "POST", "/api/workflows/outbound/deliver", `={{ JSON.stringify({ farmerId: ${V}.farmerId, conversationId: ${V}.conversationId, kind: 'payment_update', text: ${V}.farmerText, dryRun: ${V}.dryRun }) }}`, [600, 360]));
  wf.add(api("Run end (verified)", "POST", "/api/workflows/runs", `={{ JSON.stringify({ id: $('Run start (verified)').first().json.id, name: 'payment-verified', status: 'ok', output: { delivered: $json.ok } }) }}`, [800, 360]));
  wf.add(noop("Rejected (bad key) ", [400, 500]));
  wf.link("Payment verified (from API)", "Valid key (verified)?");
  wf.link("Valid key (verified)?", "Run start (verified)", 0);
  wf.link("Valid key (verified)?", "Rejected (bad key) ", 1);
  wf.chain("Run start (verified)", "Thank farmer", "Run end (verified)");
  return wf;
}

// ------------------------------------------------------------------------------------------------ 5/6. reminders (shared shape)
function reminderWorkflow(id: string, name: string, kind: "reorder" | "credit", cron: string, dueUrl: string) {
  const wf = new WF(id, name);
  const trigger = kind === "reorder" ? "Daily 09:00" : "Monday 10:00";
  wf.add(schedule(trigger, { field: "cronExpression", expression: cron }, [0, 200]));
  wf.add(runStart(name, "schedule", [200, 200]));
  wf.add(api("Get due farmers", "GET", dueUrl, null, [400, 200]));
  wf.add(code("Split due", "const due = $input.first().json.due ?? [];\nreturn due.length ? due.map((d) => ({ json: d })) : [{ json: { none: true } }];", [600, 200]));
  wf.add(ifNode("Anyone due?", [{ left: "={{ $json.none === true }}", op: "false" }], [800, 200]));
  wf.add({ name: "Loop over farmers", type: "n8n-nodes-base.splitInBatches", typeVersion: 3, position: [1000, 120], parameters: { batchSize: 1, options: {} } });
  const L = "$('Loop over farmers').item.json";
  wf.add(api("Record outbound (opt-in + daily cap)", "POST", "/api/workflows/outbound/record", `={{ JSON.stringify({ farmerId: ${L}.farmerId, kind: '${kind}', refId: ${L}.reminderId, text: ${L}.text }) }}`, [1220, 200]));
  wf.add(ifNode("Allowed?", [{ left: "={{ $json.ok === true }}", op: "true" }], [1420, 200]));
  wf.add(api("Send via Chatwoot", "POST", "/api/workflows/outbound/deliver", `={{ JSON.stringify({ farmerId: ${L}.farmerId, conversationId: ${L}.conversationId, kind: '${kind}', refId: ${L}.reminderId, text: $json.text ?? ${L}.text }) }}`, [1640, 120]));
  wf.add(randomWait("Wait 20-60 s", [1840, 120], id));
  wf.add(ifNode("Daily cap reached?", [{ left: "={{ $json.stop === true }}", op: "true" }], [1640, 320]));
  const summary = `{ due: ($('Get due farmers').first().json.due ?? []).length, sentToday: $('Record outbound (opt-in + daily cap)').isExecuted ? $('Record outbound (opt-in + daily cap)').all().filter(i => i.json.ok).length : 0 }`;
  wf.add(runEnd(name, [1220, 0], summary));
  wf.add(runEnd(name, [1840, 320], `{ stoppedAt: 'daily cap', due: ($('Get due farmers').first().json.due ?? []).length }`, "Run end (cap)"));
  wf.add(runEnd(name, [1000, 320], "{ due: 0 }", "Run end (nobody due)"));
  wf.chain(trigger, "Run start", "Get due farmers", "Split due", "Anyone due?");
  manualTriggers(wf, "Run start", [0, 380]);
  wf.link("Anyone due?", "Loop over farmers", 0);
  wf.link("Anyone due?", "Run end (nobody due)", 1);
  wf.link("Loop over farmers", "Run end", 0); // done
  wf.link("Loop over farmers", "Record outbound (opt-in + daily cap)", 1); // loop
  wf.link("Record outbound (opt-in + daily cap)", "Allowed?");
  wf.link("Allowed?", "Send via Chatwoot", 0);
  wf.link("Allowed?", "Daily cap reached?", 1);
  wf.link("Send via Chatwoot", "Wait 20-60 s");
  wf.link("Wait 20-60 s", "Loop over farmers");
  wf.link("Daily cap reached?", "Run end (cap)", 0);
  wf.link("Daily cap reached?", "Loop over farmers", 1);
  return wf;
}

// ------------------------------------------------------------------------------------------------ 7. price-broadcast
function priceBroadcast() {
  const wf = new WF("mdPriceBroadcast", "price-broadcast");
  wf.add(webhook("Start broadcast (dashboard)", "maaldost-price-broadcast", [0, 100]));
  wf.add(keyCheck("Valid key?", [200, 100]));
  wf.add(schedule("Daily 10:30 resume", { field: "cronExpression", expression: "30 10 * * *" }, [0, 320]));
  wf.add(api("Active broadcasts", "GET", "/api/workflows/broadcasts/active", null, [200, 320]));
  wf.add(code("From webhook", "return [{ json: { broadcastId: $input.first().json.body.broadcastId } }];", [400, 100]));
  wf.add(code("First active", "const b = ($input.first().json.broadcasts ?? [])[0];\nreturn [{ json: { broadcastId: b ? b.id : null } }];", [400, 320]));
  wf.add(ifNode("Broadcast to send?", [{ left: "={{ $json.broadcastId }}", op: "notEmpty" }], [600, 200]));
  wf.add({
    name: "Broadcast",
    type: "n8n-nodes-base.set",
    typeVersion: 3.4,
    position: [800, 160],
    parameters: { mode: "manual", assignments: { assignments: [{ id: uid("bc:id"), name: "broadcastId", value: "={{ $json.broadcastId }}", type: "string" }] }, options: {} },
  });
  wf.add(runStart("price-broadcast", "webhook", [1000, 160], "{ broadcastId: $json.broadcastId }"));
  const BID = "$('Broadcast').first().json.broadcastId";
  wf.add(api("Get next batch (10)", "GET", `/api/workflows/broadcast/{{ ${BID} }}/next?size=10`, null, [1200, 160]));
  wf.add(code("Split recipients", "const r = $input.first().json.recipients ?? [];\nreturn r.length ? r.map((x) => ({ json: x })) : [{ json: { none: true, status: $input.first().json.status } }];", [1400, 160]));
  wf.add(ifNode("Has recipients?", [{ left: "={{ $json.none === true }}", op: "false" }], [1600, 160]));
  wf.add({
    name: "Loop over recipients",
    type: "n8n-nodes-base.splitInBatches",
    typeVersion: 3,
    position: [1800, 80],
    parameters: { batchSize: 1, options: { reset: "={{ $prevNode.name === 'Has recipients?' }}" } },
  });
  const L = "$('Loop over recipients').item.json";
  wf.add(api("Record outbound (opt-in + daily cap)", "POST", "/api/workflows/outbound/record", `={{ JSON.stringify({ farmerId: ${L}.farmerId, kind: 'price_update', refId: ${BID}, text: ${L}.text }) }}`, [2000, 160]));
  wf.add(ifNode("Allowed?", [{ left: "={{ $json.ok === true }}", op: "true" }], [2200, 160]));
  wf.add(api("Send via Chatwoot", "POST", "/api/workflows/outbound/deliver", `={{ JSON.stringify({ farmerId: ${L}.farmerId, conversationId: ${L}.conversationId, kind: 'price_update', refId: ${BID}, text: $json.text ?? ${L}.text }) }}`, [2400, 80]));
  wf.add(randomWait("Wait 20-60 s", [2600, 80], "mdPriceBroadcast"));
  wf.add(ifNode("Daily cap reached?", [{ left: "={{ $json.stop === true }}", op: "true" }], [2400, 280]));
  wf.add(runEnd("price-broadcast", [1800, 280], `{ broadcastId: ${BID}, status: $json.status ?? 'done' }`));
  wf.add(runEnd("price-broadcast", [2600, 280], `{ broadcastId: ${BID}, paused: 'daily cap reached, resumes tomorrow 10:30' }`, "Run end (cap)"));
  wf.add(noop("Nothing to send", [800, 320]));
  wf.add(noop("Rejected (bad key)", [400, 0]));

  wf.link("Start broadcast (dashboard)", "Valid key?");
  wf.link("Valid key?", "From webhook", 0);
  wf.link("Valid key?", "Rejected (bad key)", 1);
  wf.link("Daily 10:30 resume", "Active broadcasts");
  manualTriggers(wf, "Active broadcasts", [0, 480]);
  wf.link("Active broadcasts", "First active");
  wf.link("From webhook", "Broadcast to send?");
  wf.link("First active", "Broadcast to send?");
  wf.link("Broadcast to send?", "Broadcast", 0);
  wf.link("Broadcast to send?", "Nothing to send", 1);
  wf.chain("Broadcast", "Run start", "Get next batch (10)", "Split recipients", "Has recipients?");
  wf.link("Has recipients?", "Loop over recipients", 0);
  wf.link("Has recipients?", "Run end", 1);
  wf.link("Loop over recipients", "Get next batch (10)", 0); // batch done -> fetch the next 10
  wf.link("Loop over recipients", "Record outbound (opt-in + daily cap)", 1);
  wf.link("Record outbound (opt-in + daily cap)", "Allowed?");
  wf.link("Allowed?", "Send via Chatwoot", 0);
  wf.link("Allowed?", "Daily cap reached?", 1);
  wf.link("Send via Chatwoot", "Wait 20-60 s");
  wf.link("Wait 20-60 s", "Loop over recipients");
  wf.link("Daily cap reached?", "Run end (cap)", 0);
  wf.link("Daily cap reached?", "Loop over recipients", 1);
  return wf;
}

// ------------------------------------------------------------------------------------------------ 8. human-reply-timer
function humanReplyTimer() {
  const wf = new WF("mdHumanReplyTmr1", "human-reply-timer");
  wf.add(schedule("Every 10 min", { field: "minutes", minutesInterval: 10 }, [0, 200]));
  wf.add(runStart("human-reply-timer", "schedule", [200, 200]));
  wf.add(api("Stale handoffs", "GET", "/api/workflows/stale-handoffs", null, [400, 200]));
  wf.add(
    code(
      "Split handoffs",
      "const r = $input.first().json;\nconst list = (r.handoffs ?? []).filter((h) => h.pingDue || h.afterHoursNoticeDue);\nreturn list.length ? list.map((h) => ({ json: { ...h, staffNumbers: r.staffNumbers } })) : [{ json: { none: true } }];",
      [600, 200],
    ),
  );
  wf.add(ifNode("Anyone waiting?", [{ left: "={{ $json.none === true }}", op: "false" }], [800, 200]));
  const H = "$('Split handoffs').item.json";
  wf.add(api("Ping staff (WhatsApp + note)", "POST", "/api/workflows/staff-alert", `={{ JSON.stringify({ text: ${H}.staffText, conversationId: ${H}.conversationId, skip: !${H}.pingDue }) }}`, [1000, 120]));
  wf.add(api("After-hours notice to farmer", "POST", "/api/workflows/outbound/deliver", `={{ JSON.stringify({ farmerId: ${H}.farmerId, conversationId: ${H}.conversationId, kind: 'after_hours', text: ${H}.farmerText, skip: !${H}.afterHoursNoticeDue }) }}`, [1200, 120]));
  wf.add(api("Mark handled", "POST", "/api/workflows/stale-handoffs/ack", `={{ JSON.stringify({ handoffId: ${H}.handoffId, pinged: !!${H}.pingDue, afterHoursNotice: !!${H}.afterHoursNoticeDue }) }}`, [1400, 120]));
  wf.add(runEnd("human-reply-timer", [1600, 120], "{ waiting: $('Split handoffs').all().length }"));
  wf.add(runEnd("human-reply-timer", [1000, 320], "{ waiting: 0 }", "Run end (nobody waiting)"));
  wf.chain("Every 10 min", "Run start", "Stale handoffs", "Split handoffs", "Anyone waiting?");
  manualTriggers(wf, "Run start", [0, 380]);
  wf.link("Anyone waiting?", "Ping staff (WhatsApp + note)", 0);
  wf.link("Anyone waiting?", "Run end (nobody waiting)", 1);
  wf.chain("Ping staff (WhatsApp + note)", "After-hours notice to farmer", "Mark handled", "Run end");
  return wf;
}

// ------------------------------------------------------------------------------------------------ 9. daily-owner-summary
function dailySummary() {
  const wf = new WF("mdDailySummary01", "daily-owner-summary");
  wf.add(schedule("Daily 20:00", { field: "cronExpression", expression: "0 20 * * *" }, [0, 200]));
  wf.add(runStart("daily-owner-summary", "schedule", [200, 200]));
  wf.add(api("Daily summary", "GET", "/api/workflows/daily-summary", null, [400, 200]));
  wf.add(api("Send to owner WhatsApp", "POST", "/api/workflows/staff-alert", "={{ JSON.stringify({ text: $json.text, numbers: $json.ownerNumber ? [$json.ownerNumber] : [], skip: !$json.ownerNumber }) }}", [600, 200]));
  wf.add(runEnd("daily-owner-summary", [800, 200], "{ text: $('Daily summary').first().json.text, sent: $json.sent ?? 0, skipped: $json.skipped ?? false }"));
  wf.chain("Daily 20:00", "Run start", "Daily summary", "Send to owner WhatsApp", "Run end");
  manualTriggers(wf, "Run start", [0, 380]);
  return wf;
}

export function buildAll() {
  return [
    agentWorkflow(),
    orderConfirmed(),
    orderStatusChanged(),
    paymentClaimed(),
    reminderWorkflow("mdReorderRemind1", "reorder-reminders", "reorder", "0 9 * * *", "/api/workflows/reorder-due"),
    reminderWorkflow("mdCreditRemind01", "credit-reminders", "credit", "0 10 * * 1", "/api/workflows/credit-due"),
    priceBroadcast(),
    humanReplyTimer(),
    dailySummary(),
  ];
}

if (process.argv[1]?.endsWith("build-n8n-workflows.ts")) {
  mkdirSync(OUT, { recursive: true });
  for (const wf of buildAll()) {
    writeFileSync(path.join(OUT, `${wf.name}.json`), `${JSON.stringify(wf.toJSON(), null, 2)}\n`);
    console.log(`✓ n8n/workflows/${wf.name}.json (${wf.nodes.length} nodes)`);
  }
  console.log(`chat model: ${PROVIDER} / ${LLM_MODEL}`);
}
