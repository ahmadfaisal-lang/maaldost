# Architecture

```mermaid
flowchart LR
  F[Farmer WhatsApp] <--> W[WAHA\nWhatsApp HTTP API]
  W <-- built-in Chatwoot app --> C[Chatwoot\nAPI inbox 'WhatsApp (WAHA)']
  C -- Agent Bot webhook\nmessage_created --> N[n8n\nmaaldost-agent]
  N -- POST /api/agent/inbound --> A[MaalDost web\nExpress API + React]
  N -- AI Agent tools\n/api/agent/* --> A
  N -- POST /api/agent/reply --> A
  A -- bot token: reply, notes,\nlabels, status --> C
  A <--> P[(MongoDB)]
  S[Staff / vet] <--> C
  O[Dealer owner] <--> A
  A -- event webhooks --> N2[n8n event workflows]
  N3[n8n schedules] -- /api/workflows/* --> A
```

## Message path (Plan A, verified)
1. The farmer writes on WhatsApp. WAHA (engine GOWS) receives it; WAHA's **Chatwoot app** creates/updates the contact and conversation in the Chatwoot **API inbox** (voice notes and images arrive as attachments).
2. The inbox has the **Agent Bot "MaalDost AI"**, so new conversations start as `pending` and every event is POSTed to `http://n8n:5678/webhook/maaldost-agent`.
3. n8n `maaldost-agent`:
   - **Farmer message?** (IF): `message_created`, `incoming`, not private, conversation `pending`. Anything else goes to *Track staff activity* (the API records human replies and resolutions for the human-reply timer).
   - **Preprocess** → `POST /api/agent/inbound`: dedupe on the Chatwoot message id (`ai_interactions` unique index), farmer context (creates the farmer on first contact), voice → transcript (+ private note "🎙️ Transcript: …"), image → payment proof / sick-animal check, **hard rules** (STOP, START, ask for a human, illness words). Returns `action: agent | replied | skip`.
   - **Route** (Switch) → **AI Agent** (Gemini or OpenAI chat model, Postgres chat memory keyed `cw-<conversationId>`, 12-message window, 10 HTTP Request tools, system prompt from `docs/agent-prompt.md` with the context JSON).
   - **Send reply** → `POST /api/agent/reply`: safety guards, post to Chatwoot with the bot token (unless DRY_RUN), labels (`ai-handled` / `order`), log tools, intent and latency.
   - Error output of the agent → `POST /api/agent/fail`: "Maazrat, abhi masla aa gaya…" + handoff `low_confidence` + workflow-run error.
4. Chatwoot sends outgoing messages to the inbox webhook `http://waha:3000/webhooks/chatwoot/default/<appId>`; WAHA delivers them to WhatsApp.

**Handoff:** private note with a summary (and the vet's number for animal health), labels (`needs-human` + `animal-health` / `complaint` / `payment`), status `open`, optional assignment to the first staff user with a Chatwoot agent id. While the conversation is `open` the bot stays silent; when staff resolve it, the farmer's next message opens a new pending conversation and the bot answers again.

**Graceful degradation:** no LLM key → hard rules still work, everything else is handed to staff politely; Chatwoot unreachable from n8n → Chatwoot itself opens the conversation for humans; WhatsApp disconnected → dashboard badge "WhatsApp not connected: scan the QR code"; no embedding key → offline `local-hash-v1` embeddings.

## Agent tools (n8n HTTP Request Tool → MaalDost API)
| Tool | Endpoint | Notes |
|---|---|---|
| search_catalog_and_guide | `POST /api/agent/search` | hybrid search, compact JSON for the LLM |
| list_products | `GET /api/agent/products` | optional category/animal/purpose |
| calculate_ration | `POST /api/agent/ration` | deterministic, `say` text, SAMPLE note |
| update_farmer_profile | `PATCH /api/agent/farmers/:id` | name, village, area, herd, reminder opt-in |
| create_order_draft | `POST /api/agent/orders/draft` | one draft per farmer, summary + missing fields + credit check |
| confirm_order | `POST /api/agent/orders/:id/confirm` | the farmer's **own latest message** is sent as `confirmedText`, must be a clear yes |
| cancel_order | `POST /api/agent/orders/:id/cancel` | only before dispatch |
| get_orders / get_balance | `GET /api/agent/orders`, `/balance/:farmerId` | |
| send_ledger_sheet | `POST /api/agent/ledger-sheet` | PDF (pdfkit) of all debits and credits, sent through WAHA; text sheet if the file cannot go; never in groups |
| request_human | `POST /api/agent/handoff` | Chatwoot note + labels + open |

The farmer id, conversation id and message id are taken from the Preprocess node, never from the LLM.

## Semantic search (`server/services/search.ts`)
normalize (Roman Urdu spelling variants, emojis) → glossary expansion (+ filters animal/purpose/category) → LLM rewrite to English + Urdu phrases (cached 24 h) → cosine similarity computed in the API over the dealer's products, guide chunks and FAQs (embeddings stored on the documents; top 20 each, same embedding model only) → keyword search (word-overlap and trigram/prefix ranking from `shared/text-rank.ts`) → Reciprocal Rank Fusion `1/(60+rank)` → product filter boost ×(1+0.25·matches), how-to boost for guide/FAQ → top N. Every query is logged (`search_logs`) for the "no results" analytics.

## Workflows (n8n)
| Workflow | Trigger | Flow |
|---|---|---|
| maaldost-agent | Chatwoot agent bot webhook | above |
| order-confirmed | API webhook | private note + `order` label → WhatsApp alert to staff (WAHA) → message to the farmer for dashboard orders → run log |
| order-status-changed | API webhook | dispatched / delivered / cancelled message to the farmer |
| payment-claimed | API webhooks (claimed, verified) | note + `payment` label; after staff verify: thank-you message (ledger credit written by the API) |
| reorder-reminders | daily 09:00 (+ manual) | `reorder-due` → loop: `outbound/record` (opt-in + cap, stop at cap) → deliver via Chatwoot → wait 20–60 s |
| credit-reminders | Monday 10:00 (+ manual) | same pattern, max once a week per farmer |
| price-broadcast | dashboard "Start" webhook + daily 10:30 resume | batches of 10 from `broadcast/:id/next`, same gate + wait, stop button, resumes after the daily cap |
| human-reply-timer | every 10 min | stale handoffs → ping staff (WhatsApp + Chatwoot note), after-hours notice to the farmer once |
| daily-owner-summary | daily 20:00 | orders, bags, revenue, pending payments, AI vs human chats, top questions, low stock → owner's WhatsApp |

Every workflow writes start/end rows to `workflow_runs` (dashboard: Settings → Workflow runs). Message texts are built by the API from `shared/templates.ts`.

## Data model
MongoDB collections (Mongoose, `server/db/models.ts`): dealers, users, products, price_history, knowledge_docs, knowledge_chunks, faqs, glossary, ration_rules, areas, farmers, herds, orders (line items embedded as `items`), payments, ledger_entries, reminders, broadcasts, broadcast_recipients, outbound_log, outbound_days, ai_interactions, handoffs, workflow_runs, search_logs, counters. Ids are UUID strings. Every dealer-owned document has `dealerId` and every query filters by it. Unique indexes back the safety rules: `(dealerId, phone)` on farmers, `chatwootMessageId` (message dedupe), one recipient per broadcast and farmer. Concurrency without transactions: confirm/cancel/verify are single `findOneAndUpdate` calls guarded on the current status, the daily outbound cap is an atomic counter per dealer and day (`outbound_days`), order codes come from `counters`.

Ledger: confirmed order = debit, verified payment = credit, balance = what the farmer owes.

## Web app
MERN. **Express 5** (`server/app.ts`) serves the JSON API under `/api` and, in production, the built **React** SPA (`client/dist`, with a fallback to `index.html` for client routes). Each dashboard page loads one view (`GET /api/views/<page>`); forms call the REST API (`server/routes/dashboard.ts`, session-auth and role-checked) through `client/src/lib/actions.ts`, then every mounted view refetches. Sign-in sets a signed httpOnly JWT cookie (14 days); each request also checks the user still exists, so removed users are signed out at once. Roles owner/staff/rider. Indexes are created on start (`ensureIndexes`), so a fresh MongoDB needs no migration step.
