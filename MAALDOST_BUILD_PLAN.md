# MAALDOST: Full Build Plan (for Claude Code)

**MaalDost** ("friend of your livestock") is a WhatsApp AI assistant plus a web dashboard for **wanda (animal feed) dealers and the dairy farmers who buy from them**. Farmers chat on WhatsApp in Urdu, Roman Urdu or Punjabi, by text or voice note. The AI answers from the dealer's own catalog and feeding guide, works out how much feed is needed, takes orders, reads payment screenshots, sends reorder and credit reminders, and hands a chat to a real person in Chatwoot whenever needed.

**Required stack (set by the professor):** Chatwoot + WAHA + n8n for AI.

> **For the human (Ahmad):** put this file in an empty folder as `MAALDOST_BUILD_PLAN.md`, complete the prerequisites in Section 3.1, then start Claude Code in that folder and paste:
>
> `Read MAALDOST_BUILD_PLAN.md completely, then build the whole project end to end, phase by phase, following every rule in Section 0. Don't stop to ask me questions; log decisions in docs/DECISIONS.md and keep docs/PROGRESS.md updated.`
>
> A project this size usually takes Claude Code more than one session. If it stops, open a new session and paste: `Continue building from docs/PROGRESS.md, following MAALDOST_BUILD_PLAN.md.`

---

## 0. Rules for Claude Code (read first, follow throughout)

1. **Work autonomously.** Don't stop to ask questions. When something is unspecified, choose the simplest sensible option, record it in `docs/DECISIONS.md` (decision + reason), and continue.
2. **Track progress** in `docs/PROGRESS.md`: every phase and task from Section 12 as checkboxes, ticked as you go. A new session must be able to resume from this file alone.
3. **Verify APIs before coding against them.** WAHA, Chatwoot, n8n, the Vercel AI SDK and Drizzle change often. Before writing integration code, read the running service's API docs (WAHA's Swagger UI on its own port, Chatwoot's API reference, n8n node docs) and the links in Section 14. **The real, running version's API wins over any snippet in this file.** Note any differences in DECISIONS.md.
4. **Quality gate after every phase:** `pnpm typecheck`, `pnpm lint`, `pnpm test` pass; `docker compose ps` shows all services healthy. Fix before moving on.
5. **Graceful degradation:** a missing API key or a disconnected WhatsApp session must never crash the app. The dashboard shows a clear status ("WhatsApp not connected: scan the QR code", "LLM key missing").
6. **No secrets in git.** Commit only `.env.example`.
7. **Safety rules for animal advice (must be enforced in code and prompts):**
   - Feed amounts come **only** from the dealer's ration rules table (Section 4), computed by deterministic code, never made up by the LLM.
   - The bot **never diagnoses** sick animals or suggests medicines. Anything about illness goes to a human/vet immediately (Section 7.5).
   - Seed values are labelled **SAMPLE**. While the ration rules are still the sample ones, every ration answer says the amounts are general and should be confirmed with the dealer.
8. **WhatsApp ban-risk rules (WAHA is unofficial and works through WhatsApp Web):** the bot mainly replies to farmers who messaged first. Outbound messages (reminders, price updates) go **only** to farmers who opted in, with a daily cap (default 30), random 20–60 s gaps, no links in a first-time message, and an instant stop when a farmer replies "STOP" / "band karo". These limits must be enforced in code, not just written in docs.
9. **Channel-agnostic design:** the AI talks to **Chatwoot**, never directly to WAHA. Later, switching to the official WhatsApp Business API only means changing the Chatwoot inbox.
10. **Commit after each phase**, and keep `README.md` current (setup, services, ports, env vars, demo script).

---

## 1. Product summary

### Users
- **Farmers** (main WhatsApp users): small and medium dairy farmers with 2–50 buffaloes/cows (also goats and sheep). They prefer voice notes and Urdu or Punjabi, and have basic phones with WhatsApp.
- **Dealer owner** (main web user): runs a wanda/feed shop or a feed mill's distributorship. Manages products, prices, credit (udhaar), deliveries and staff.
- **Dealer staff and riders:** answer handed-off chats in Chatwoot, confirm payments, deliver orders.
- **Vet / nutrition advisor** (optional Chatwoot agent): receives animal-health handoffs.

### What a farmer can do on WhatsApp
- Ask what to feed ("meri bhains 8 litre doodh deti hai, kaunsi wanda doon?").
- Get a ration estimate: kg per day, bags per month and monthly cost, based on herd size and milk.
- Ask prices and stock ("binola khal ka rate kya hai?").
- Place an order (bags, delivery area, cash / JazzCash / Easypaisa / credit), confirm it, and track it.
- Send a payment screenshot and have it matched to the order (staff do the final verification).
- Check their credit balance.
- Get reorder reminders ("aapki 10 bori ~3 din mein khatam ho jayengi") and credit reminders, only if they opted in.
- Ask for a human at any time ("kisi bande se baat karwao"), or get handed to a vet if an animal seems sick.

### What a dealer can do on the dashboard
- Manage products, prices (with history), stock, areas and delivery days.
- Upload the feeding guide and FAQs (the knowledge base) and test semantic search.
- Set ration rules, view farmers and herds, orders, payments, the credit ledger, reminders and broadcasts.
- See WhatsApp connection status (scan the QR), AI performance analytics, and workflow runs.

### The three mandatory AI features
| Requirement | How MaalDost meets it |
|---|---|
| **AI semantic search** | Hybrid (pgvector + keyword) search over products, feeding guides and FAQs, with a Roman Urdu/Urdu/Punjabi glossary and LLM query expansion. "doodh barhane wali wanda" finds "Milk Booster 20% protein". |
| **AI chatbot** | WhatsApp bot (WAHA → Chatwoot → n8n AI Agent) that understands text, voice notes and images, uses tools to quote prices, compute rations and place orders, and hands off to humans in Chatwoot. |
| **AI workflow automation** | n8n workflows: conversation handling, voice transcription, payment-proof reading, order notifications, reorder and credit reminders, daily owner summary, throttled price-update broadcasts, and the human-reply timer. |

---

## 2. Architecture and tech stack

```mermaid
flowchart LR
  F[Farmer WhatsApp] <--> W[WAHA\nWhatsApp HTTP API]
  W <-- built-in Chatwoot app\nvia Redis --> C[Chatwoot\nshared inbox]
  C -- Agent Bot webhook\nmessage_created --> N[n8n\nAI Agent workflow]
  N -- tools: HTTP --> A[MaalDost Web App\nNext.js API]
  A <--> P[(Postgres + pgvector)]
  N -- reply / handoff / notes\nChatwoot API --> C
  S[Dealer staff / vet] <--> C
  O[Dealer owner] <--> A
  N -- schedules: reminders,\nsummaries, broadcasts --> A
```

**Message path:** the farmer sends a message → WAHA receives it → WAHA's **built-in Chatwoot app** creates or updates the conversation in a Chatwoot **API inbox** → the inbox's **Agent Bot** sends a `message_created` webhook to n8n → the n8n AI Agent (with memory and tools that call the MaalDost API) writes a reply → n8n posts it to the conversation through the Chatwoot API → WAHA's app sends it to WhatsApp. **Handoff:** n8n switches the conversation from `pending` to `open`, adds a label and a private-note summary; a human replies in Chatwoot; the bot stays quiet while the conversation is `open`.

**Fallback path (Plan B):** if WAHA's Chatwoot app can't sync voice notes/images properly in the installed version, build the glue in n8n instead: WAHA webhook → n8n → Chatwoot API (incoming message) and Chatwoot webhook → n8n → WAHA `sendText`/`sendFile`. WAHA's maintainers publish n8n templates for this (Section 14). Implement Plan A first, test voice notes and images, switch to Plan B only if needed, and record the result in DECISIONS.md.

| Layer | Choice |
|---|---|
| Web app | **Next.js** (App Router, TypeScript strict) full-stack: dashboard, public pages, and REST route handlers under `/api`. Tailwind CSS + shadcn/ui, Recharts. |
| Database | **PostgreSQL 16 + pgvector** (`pgvector/pgvector:pg16` image). One server, three databases: `maaldost`, `chatwoot`, `n8n`. ORM: **Drizzle** (native `vector` column + cosine distance helpers). `pg_trgm` for fuzzy keyword search. |
| Auth | Auth.js (credentials) with roles `owner` / `staff` / `rider`, multi-tenant by `dealerId` |
| AI in the web app | Vercel AI SDK (`ai`) with `@ai-sdk/google` (Gemini) and `@ai-sdk/openai`; provider set by env. Used for embeddings, transcription, image reading and query expansion. |
| AI agent | **n8n AI Agent node** + chat model node (Gemini or OpenAI) + **Postgres Chat Memory** (keyed by Chatwoot conversation id) + HTTP Request Tool nodes calling the MaalDost agent API |
| WhatsApp | **WAHA** (`devlikeapro/waha`; since version 2026.6.1 the former Plus features, including multimedia and multiple sessions, are in the free image). Engine: `GOWS` (light) or `WEBJS`; pick what works and note it. |
| Inbox | **Chatwoot** self-hosted (`chatwoot/chatwoot`, Rails + Sidekiq, needs Postgres + Redis) |
| Automation | **n8n** self-hosted (`n8nio/n8n`) |
| Cache/queue | Redis 7 (shared by Chatwoot and the WAHA apps) |
| Files | Local volume via MinIO (S3-compatible) or Cloudinary; pick one, behind a `storage` interface |
| Tests | Vitest (unit), Playwright (dashboard smoke), an agent eval script (Section 11) |
| Deploy | One VPS with Docker Compose (all services) + Caddy for HTTPS. Optionally the web app on Vercel. |

### Repo layout
```
maaldost/
├─ app/ … (Next.js App Router: (dashboard)/, (public)/, api/)
├─ src/
│  ├─ db/ (drizzle schema, migrations, seed)
│  ├─ lib/ (chatwoot.ts, waha.ts, ai.ts, search.ts, ration.ts, orders.ts, phone.ts, storage.ts, outbound.ts)
│  └─ server/ (services used by route handlers)
├─ infra/
│  ├─ docker-compose.yml
│  ├─ postgres/init.sql          # creates databases maaldost, chatwoot, n8n + extensions vector, pg_trgm
│  └─ Caddyfile (prod)
├─ n8n/workflows/*.json           # importable workflow exports
├─ scripts/ (setup-chatwoot.ts, setup-waha.ts, import-n8n.sh, seed.ts, eval-agent.ts)
├─ evals/messages.jsonl           # sample farmer messages + expected behaviour
├─ docs/ (PROGRESS.md, DECISIONS.md, ARCHITECTURE.md, DEMO.md, MANUAL-TESTS.md, SETUP-CHATWOOT.md)
├─ .env.example
└─ README.md
```

### Ports (local)
web `3000` · Chatwoot `3001` · WAHA `3002` · n8n `5678` · Postgres `5432` · Redis `6379` · MinIO `9000/9001`. Containers talk over the compose network by service name (`http://chatwoot:3000`, `http://waha:3000`, `http://n8n:5678`, `http://web:3000`), so **no tunnel is needed locally**. Run the web app inside compose too (or use `host.docker.internal` for local `pnpm dev`; document both).

---

## 3. Prerequisites and environment

### 3.1 The human must prepare
| Item | Why |
|---|---|
| **A spare SIM + phone with WhatsApp** (not your personal number) | WAHA links to it by scanning a QR code; protects your own number from ban risk |
| A second phone/number | To play the "farmer" during testing |
| Docker Desktop (or Docker Engine) with ~6 GB RAM free | Chatwoot + WAHA + n8n + Postgres + Redis |
| Gemini API key (Google AI Studio) **or** OpenAI key | LLM, embeddings, transcription, vision |
| Node.js 22+ and pnpm | Web app |
| Optional: Cloudinary account | If not using MinIO |
| For deploy: a small VPS (2 vCPU / 4 GB+) and a domain | Production |

### 3.2 `.env.example`
```bash
# ---- general
NODE_ENV=development
APP_URL=http://localhost:3000
AUTH_SECRET=change-me
INTERNAL_API_KEY=change-me-long-random        # n8n -> MaalDost agent API
DRY_RUN=false                                 # true = n8n/agent replies are logged, not sent (for evals)
TZ=Asia/Karachi

# ---- database
POSTGRES_PASSWORD=change-me
DATABASE_URL=postgres://postgres:${POSTGRES_PASSWORD}@postgres:5432/maaldost
REDIS_URL=redis://redis:6379

# ---- AI
LLM_PROVIDER=google                           # google | openai
GOOGLE_GENERATIVE_AI_API_KEY=
OPENAI_API_KEY=
LLM_MODEL=                                    # current fast model id (check provider docs at build time)
VISION_MODEL=
TRANSCRIBE_MODEL=                             # model that accepts audio (Gemini handles Urdu/Punjabi audio)
EMBEDDING_PROVIDER=openai                     # openai | google
EMBEDDING_MODEL=text-embedding-3-small
EMBEDDING_DIMENSIONS=1536

# ---- Chatwoot
CHATWOOT_URL=http://chatwoot:3000             # internal
CHATWOOT_PUBLIC_URL=http://localhost:3001
CHATWOOT_SECRET_KEY_BASE=change-me-64-hex
CHATWOOT_ACCOUNT_ID=1
CHATWOOT_API_TOKEN=                           # admin user access token (from profile settings), used by the app
CHATWOOT_BOT_TOKEN=                           # agent bot access token, used by n8n to reply
CHATWOOT_INBOX_ID=
CHATWOOT_INBOX_IDENTIFIER=
CHATWOOT_WEBHOOK_SECRET=                      # to verify agent-bot payloads if supported

# ---- WAHA
WAHA_URL=http://waha:3000
WAHA_API_KEY=change-me                        # sent as X-Api-Key
WAHA_API_KEY_PLAIN=change-me                  # required by WAHA apps
WAHA_SESSION=default
WHATSAPP_DEFAULT_ENGINE=GOWS
WAHA_APPS_ENABLED=True
WAHA_DASHBOARD_USERNAME=admin
WAHA_DASHBOARD_PASSWORD=change-me

# ---- n8n
N8N_URL=http://n8n:5678
N8N_ENCRYPTION_KEY=change-me
N8N_AGENT_WEBHOOK_PATH=/webhook/maaldost-agent

# ---- outbound safety
OUTBOUND_DAILY_LIMIT=30
OUTBOUND_MIN_GAP_SECONDS=20
OUTBOUND_MAX_GAP_SECONDS=60
STAFF_WHATSAPP_NUMBERS=                       # comma separated, E.164, for internal alerts

# ---- storage
STORAGE_DRIVER=minio                          # minio | cloudinary
MINIO_ROOT_USER=minio
MINIO_ROOT_PASSWORD=change-me
CLOUDINARY_URL=

# ---- seed
SEED_DEALER_NAME=Demo Wanda Store
SEED_DEALER_CITY=Sahiwal
```

---

## 4. Data model (Drizzle, database `maaldost`)

Every table has `id` (uuid), `createdAt`, `updatedAt`; every dealer-owned row has `dealerId` and every query filters by it.

```ts
dealers        { name, slug, city, phone, whatsappNumber, wahaSession, chatwootAccountId, chatwootInboxId,
                 businessHours: {day, open, close}[], vetName?, vetPhone?, defaultLanguage: 'roman_ur'|'ur'|'pa'|'en',
                 settings: { outboundDailyLimit, humanReplyTimeoutMin: 15, deliveryNote? } }
users          { dealerId, name, email, passwordHash, role: 'owner'|'staff'|'rider', phone?, chatwootAgentId? }

products       { dealerId, name, nameUr?, brand?, category: 'wanda'|'khal'|'binola'|'chokar'|'mineral_mix'|'silage'|'fodder'|'other',
                 animalTypes: ('buffalo'|'cow'|'goat'|'sheep'|'calf')[], purpose: ('milk'|'fattening'|'growth'|'maintenance')[],
                 proteinPct?, fatPct?, fiberPct?, bagKg, pricePerBag, priceUpdatedAt, stockBags, active,
                 description, descriptionUr?, imageUrl?, isSample: boolean, embedding: vector(EMBEDDING_DIMENSIONS) }
priceHistory   { productId, price, changedBy, changedAt }

knowledgeDocs  { dealerId, title, kind: 'feeding_guide'|'faq'|'policy'|'product_sheet', fileUrl?, rawText?, status: 'processing'|'ready'|'failed', isSample }
knowledgeChunks{ docId, dealerId, text, lang, sourceLabel, embedding: vector, tsv: tsvector }
faqs           { dealerId, question, answer, answerUr?, embedding: vector }
glossary       { term, variants: string[], meaningEn, category }   // global, seeded (Section 6.1)

rationRules    { dealerId, species, stage: 'milking'|'dry'|'heifer'|'calf'|'fattening',
                 baseKgPerDay, kgPerLitreMilk, maxKgPerDay, recommendedProductId?, notes, isSample: boolean }

farmers        { dealerId, phone (E.164, unique per dealer), whatsappChatId, name?, village?, areaId?, language,
                 chatwootContactId?, optInReminders: boolean, optInPriceUpdates: boolean, optedOutAt?,
                 creditLimit, notes?, lastMessageAt }
herds          { farmerId, species, stage, count, avgMilkLitres?, updatedAt }
areas          { dealerId, name, nameUr?, deliveryFee, deliveryDays: string[], riderUserId? }

orders         { dealerId, farmerId, code /* MD-1042 */, status: 'draft'|'confirmed'|'dispatched'|'delivered'|'cancelled',
                 source: 'whatsapp_ai'|'whatsapp_staff'|'dashboard', areaId?, address?, lat?, lng?, deliveryDate?,
                 paymentMethod: 'cash'|'jazzcash'|'easypaisa'|'bank'|'credit', paymentStatus: 'unpaid'|'claimed'|'partial'|'paid',
                 subtotal, deliveryFee, total, chatwootConversationId?, confirmedAt?, dispatchedAt?, deliveredAt?, publicToken }
orderItems     { orderId, productId, qtyBags, unitPrice, lineTotal }
payments       { dealerId, farmerId, orderId?, amount, method, txnId?, paidAt?, proofUrl?, extracted: json,
                 status: 'claimed'|'verified'|'rejected', verifiedBy? }
ledgerEntries  { dealerId, farmerId, type: 'debit'|'credit', amount, orderId?, paymentId?, note, at }

reminders      { dealerId, farmerId, type: 'reorder'|'credit'|'price_update', dueAt, sentAt?, status: 'queued'|'sent'|'skipped'|'failed', text }
broadcasts     { dealerId, text, productIds: uuid[], audience: 'opted_in_price_updates', status: 'draft'|'sending'|'done'|'stopped', sentCount, createdBy }
outboundLog    { dealerId, farmerId, kind, sentAt }    // enforces daily cap

aiInteractions { dealerId, farmerId?, chatwootConversationId, chatwootMessageId (unique: dedupe), inputType: 'text'|'voice'|'image',
                 inputText, transcript?, intent?, toolsUsed: string[], replyText?, handoff: boolean, handoffReason?, latencyMs, at }
workflowRuns   { name, trigger: 'schedule'|'webhook'|'manual', status: 'running'|'ok'|'error', input?, output?, error?, startedAt, finishedAt }
```

Indexes: HNSW (`vector_cosine_ops`) on every `embedding` column; GIN on `tsv` and trigram GIN on `products.name`, `products.nameUr`; unique `(dealerId, phone)` on farmers; unique `chatwootMessageId`.

**Phone normalization** (`lib/phone.ts`, unit-tested): `03001234567`, `+92 300 1234567` and `923001234567` → `+923001234567`; WAHA chat id `923001234567@c.us` ↔ E.164.

---

## 5. MaalDost API

### 5.1 Dashboard API (`/api/*`, session auth, role-checked, dealer-scoped)
CRUD for `products` (+ price change creates `priceHistory`), `areas`, `farmers` (+ herds), `orders` (+ status transitions), `payments` (verify/reject), `ledger`, `rationRules`, `faqs`, `knowledgeDocs` (upload → chunk → embed), `broadcasts` (create, start, stop), `users` (owner only).
Plus: `GET /api/search?q=` (test semantic search), `GET /api/analytics/*`, `GET /api/whatsapp/status` and `GET /api/whatsapp/qr` (proxy to WAHA; the session must be connected before the bot works), `GET /api/workflow-runs`.

### 5.2 Agent tool API (`/api/agent/*`, header `x-internal-key`) used by n8n
All responses are small JSON that is easy for an LLM to read; include a `say` field with suggested short Roman Urdu text where helpful. Every handler logs to `aiInteractions` when given `conversationId`.

```
POST /api/agent/context            {phone, conversationId, contactName?}
     -> farmer profile (creates farmer if new), herd, open orders, balance, language, opt-ins,
        dealer info (name, hours, isOpenNow, areas, vet contact), rationRulesAreSample
PATCH /api/agent/farmers/:id       {name?, village?, areaId?, language?, herd?: [{species, stage, count, avgMilkLitres}], optInReminders?, optInPriceUpdates?}
POST /api/agent/search             {query, limit?}  -> hybrid results across products, guide chunks, FAQs (Section 6)
GET  /api/agent/products           ?category=&animal=&purpose=  -> active products with price, bag size, stock
POST /api/agent/ration             {species, stage, count, milkLitres?} OR {farmerId}  -> Section 7.3 result
POST /api/agent/orders/draft       {farmerId, items:[{productId|productName, qtyBags}], areaId?, address?, paymentMethod?}
     -> draft order with resolved products, prices, delivery fee, total, next delivery date, missing fields list
POST /api/agent/orders/:id/confirm {confirmedText}  -> requires a draft whose summary was shown; sets confirmed; triggers order-confirmed workflow
POST /api/agent/orders/:id/cancel  -> only if not dispatched
GET  /api/agent/orders             ?farmerId=  -> recent orders with status + public tracking link
GET  /api/agent/balance/:farmerId  -> balance, credit limit, last payment
POST /api/agent/transcribe         {attachmentUrl, mimeType}  -> {text, language}
POST /api/agent/image              {attachmentUrl, farmerId}  -> {kind: 'payment_proof'|'animal'|'product'|'other', ...}
                                      payment_proof: {amount, txnId, date, method, matchedOrderId?} -> creates payments(claimed)
                                      animal: {healthConcern: boolean, description} (no diagnosis)
POST /api/agent/handoff            {conversationId, farmerId?, reason: 'asked_for_human'|'animal_health'|'complaint'|'out_of_scope'|'low_confidence'|'payment_issue', summary}
     -> Chatwoot: private note with summary + label(s) + status 'open' (+ assign by area/role if set); returns {say}
POST /api/agent/optout             {farmerId}  -> opt out of all outbound
POST /api/agent/log                {interaction fields}
```

### 5.3 Workflow API (`/api/workflows/*`, `x-internal-key`) used by scheduled n8n workflows
```
GET  /api/workflows/reorder-due        -> farmers whose estimated feed runs out within 3 days (Section 8)
GET  /api/workflows/credit-due         -> farmers with overdue balance > 0 and opted in
GET  /api/workflows/daily-summary      -> text summary for the owner
GET  /api/workflows/broadcast/:id/next -> next recipient batch respecting caps (returns [] when done)
POST /api/workflows/outbound/record    {farmerId, kind}  -> enforces daily cap; 409 if cap reached
GET  /api/workflows/stale-handoffs     -> open conversations with no human reply after timeout
POST /api/workflows/runs               {name, status, ...}  -> workflowRuns
```

**Chatwoot client** (`lib/chatwoot.ts`): create message (outgoing or private note), toggle conversation status, add labels, assign agent/team, get conversation, update contact attributes. Base `{CHATWOOT_URL}/api/v1/accounts/{accountId}/…`, header `api_access_token`. Confirm the exact paths in Chatwoot's API reference.

**WAHA client** (`lib/waha.ts`): session status, QR (for the dashboard), send text/file to a chat (used only by Plan B and by staff-alert messages). Header `X-Api-Key`. Confirm the paths in WAHA's Swagger UI.

---

## 6. AI Feature 1: Semantic search

### 6.1 Glossary (seeded, global)
Map farmer words to meanings for query expansion, e.g. wanda (concentrate feed), khal (oil cake), binola (cottonseed), sarson khal (mustard cake), chokar (wheat bran), bhoosa/toori (wheat straw), chara/sabz chara (green fodder), silage/achaar, doodh (milk), bhains/majh (buffalo), gaan/gaye (cow), bakri (goat), bheer (sheep), kata/katti/vachha (calf), soka/khushk (dry animal), garbh/gaban (pregnant), bori (bag), rate/qeemat (price), udhaar (credit). Include Urdu-script variants. Keep it in `src/db/seed/glossary.ts`; dealers can add terms.

### 6.2 Pipeline (`lib/search.ts`)
1. **Normalize:** lowercase, strip emojis, unify common Roman Urdu spellings (e.g. "doodh/dudh/doud").
2. **Glossary expansion:** append English meanings of any matched terms.
3. **LLM query rewrite** (cheap model, cached by query hash for 24 h): rewrite the query into one English and one Urdu search phrase, plus extracted filters `{animal, purpose, category}`.
4. **Vector search** with pgvector cosine (HNSW) over `products.embedding`, `knowledgeChunks.embedding`, `faqs.embedding` (dealer-scoped), top 20 each.
5. **Keyword search:** `tsv` full-text on chunks plus a `pg_trgm` similarity on product names.
6. **Merge with Reciprocal Rank Fusion** (`1/(60+rank)`), boost products that match extracted filters, return the top `limit` with `type`, `title`, `snippet`, `sourceLabel`, and price/stock for products.

Embeddings are created when a product, FAQ or doc chunk is saved or edited (re-embed on change). Docs are chunked heading-aware (~500 tokens, 80 overlap); PDFs are extracted with `unpdf`, images/scans read with the vision model.

**Dashboard "Search tester"** page: type a farmer-style query and see results with scores, so the dealer can check that their catalog is findable.

Unit tests: normalization, glossary expansion, RRF merge, filter boosting.

---

## 7. AI Feature 2: The WhatsApp chatbot (n8n AI Agent)

### 7.1 Setup scripts
- `scripts/setup-chatwoot.ts` (idempotent): using `CHATWOOT_API_TOKEN`, create (if missing) an **API channel inbox** "WhatsApp (WAHA)", an **Agent Bot** "MaalDost AI" with outgoing URL `http://n8n:5678/webhook/maaldost-agent`, and connect the bot to the inbox. Create labels `ai-handled`, `needs-human`, `animal-health`, `order`, `payment`, `complaint`. Print the inbox id, inbox identifier and bot token to put into `.env`. `docs/SETUP-CHATWOOT.md` covers the one-time manual steps: first-run admin account onboarding, copying the access token, and disabling public signup.
- `scripts/setup-waha.ts`: create/start session `WAHA_SESSION`, configure WAHA's **Chatwoot app** for that session (url, accountId, accountToken, inboxId, inboxIdentifier; follow the WAHA Chatwoot app docs), and print the dashboard link to scan the QR. The web dashboard also shows the QR (`/settings/whatsapp`).
- `scripts/import-n8n.sh`: import every `n8n/workflows/*.json` with `n8n import:workflow`, set credentials from env, and activate them (document any manual credential step).

### 7.2 Workflow `maaldost-agent.json` (the brain)
Trigger: **Webhook** `POST /webhook/maaldost-agent` (Chatwoot agent-bot events).
1. **Filter:** event `message_created`, `message_type` incoming, sender is the contact (not an agent/bot), conversation status `pending`. Otherwise stop. (While a human has the chat open, the bot stays silent.)
2. **Dedupe:** skip if `chatwootMessageId` was already handled (call `/api/agent/log` with check-and-insert semantics).
3. **Context:** `POST /api/agent/context` with the contact phone + conversation id.
4. **Input type:**
   - audio attachment → `/api/agent/transcribe` → text; post a **private note** "🎙️ Transcript: …" so staff can read it.
   - image attachment → `/api/agent/image` → if `payment_proof`: reply with the matched result ("Rs 12,600 ki payment mili, order MD-1042 se match hui. Staff confirm karega."); if `animal` with a health concern → **handoff** `animal_health`; else pass the description to the agent as context.
   - text → as is.
5. **Hard rules before the LLM** (deterministic, unit-tested in the API or a Code node): "STOP"/"band karo" → opt out + confirm; "insaan/bande se baat/human/agent" → handoff `asked_for_human`; illness keywords (bemaar, bukhar, chara nahi kha rahi, phool gayi, khoon, dast, thanon mein sozish, etc.) → handoff `animal_health` with a safe message + vet contact.
6. **AI Agent node:**
   - Chat model: Gemini or OpenAI (from credentials).
   - Memory: Postgres Chat Memory, session key = conversation id, window of ~12 messages.
   - Tools (HTTP Request Tool nodes → `/api/agent/*`, each with a clear description): `search_catalog_and_guide`, `list_products`, `calculate_ration`, `update_farmer_profile`, `create_order_draft`, `confirm_order`, `cancel_order`, `get_orders`, `get_balance`, `request_human`.
   - System prompt: Section 7.4 with the context JSON injected.
7. **Send reply:** `POST` Chatwoot create-message (outgoing) on that conversation using `CHATWOOT_BOT_TOKEN`. If `DRY_RUN=true`, send to `/api/agent/log` only.
8. **Log:** `/api/agent/log` with intent, tools used, latency and handoff flag. Add label `ai-handled` (or the handoff labels).
9. **Error branch:** on any failure send the farmer "Maazrat, abhi masla aa gaya. Hamara banda jald jawab dega." and hand off with reason `low_confidence`; record a workflowRun error.

### 7.3 Ration calculator (deterministic, `lib/ration.ts`, unit-tested)
For each herd line: `kgPerAnimal = min(maxKgPerDay, baseKgPerDay + kgPerLitreMilk × avgMilkLitres)` (milking stage), or `baseKgPerDay` for other stages; total kg/day = Σ kg × count; bags/month = ceil(total × 30 / bagKg); cost/month = bags × pricePerBag of the recommended product. Return the per-line breakdown, totals, the recommended product, `isSample` and a `say` text. **The LLM must call this tool for any amount; the prompt forbids stating amounts without it.**

### 7.4 Agent system prompt (store in the n8n workflow and in `docs/agent-prompt.md`)
```
You are "MaalDost", the WhatsApp assistant of {dealer.name}, a wanda / animal-feed dealer in {dealer.city}.
You help dairy and livestock farmers choose feed, know prices, place orders and track them.

LANGUAGE
- Reply in the farmer's language and script: Roman Urdu by default; Urdu script if they write in Urdu; simple Punjabi words are fine.
- WhatsApp style: 1-4 short lines, simple words, numbers as digits, prices as "Rs 3,150 per bori (40 kg)". At most one emoji.

TRUTH RULES
- Never guess prices, stock, delivery fees or dates: always use tools.
- Feed amounts ONLY from the calculate_ration tool. If rationRulesAreSample is true, add: "Ye aam andaza hai, dealer se confirm kar lein."
- For product questions, use search_catalog_and_guide and answer from the results; if nothing relevant is found, say so and offer a human.
- Never diagnose illness or suggest medicines/injections/doses. For any sign of illness, call request_human with reason animal_health
  and tell the farmer to contact the vet ({dealer.vetName} {dealer.vetPhone}) right away.

ORDERS
- Collect: products and number of bags, delivery area (from the list), address/landmark, payment method.
- Call create_order_draft, show the summary (items, total, delivery date) and ask "Confirm karein? (haan / nahi)".
- Only call confirm_order after a clear yes ("haan", "ji", "confirm", "theek hai") to that summary.
- Credit (udhaar) orders are only possible within the credit limit; otherwise offer cash/JazzCash/Easypaisa or a human.

PROFILE
- If herd size or milk per animal is unknown and needed, ask once, then save it with update_farmer_profile.
- Ask for the farmer's name and village naturally in the first conversation and save them.
- Ask whether they want reorder reminders; save the answer (optInReminders). Never pressure.

HANDOFF (call request_human)
- The farmer asks for a person, is angry or complaining, has a payment problem, wants a big/bulk deal or special price,
  asks something outside feed/orders, or you are unsure after one try.
- After handoff, tell them a team member will reply (mention business hours if the shop is closed now: isOpenNow=false).

CONTEXT
{context_json}
```

### 7.5 Health and safety handling
The illness keyword list plus the vision check route to `request_human(animal_health)` with the label `animal-health`, and a reply that includes the vet's number. The prompt rule is a second layer. Add eval cases (Section 11) to confirm the bot never gives medicine advice.

---

## 8. AI Feature 3: Workflow automation (n8n)

All workflows live in `n8n/workflows/` as valid importable JSON (Webhook, Schedule Trigger, HTTP Request, IF, Split In Batches/Loop, Wait, Code, AI Agent, chat model, Postgres Chat Memory nodes). Credentials come from env (n8n credentials or `$env`; document which). Each workflow posts start/end to `/api/workflows/runs`.

| Workflow | Trigger | What it does |
|---|---|---|
| `maaldost-agent` | Webhook (Chatwoot agent bot) | The chatbot (Section 7.2) |
| `order-confirmed` | Webhook from the API on confirm | Private note + label `order` in Chatwoot; WhatsApp alert to staff numbers (WAHA send) with order summary and map link; reply to the farmer with the order code and tracking link |
| `order-status-changed` | Webhook from the API (dispatched/delivered) | Notify the farmer in their conversation ("Aapka order MD-1042 rawana ho gaya, rider: …") |
| `payment-claimed` | Webhook from the API | Private note with the extracted amount/txn id + label `payment`; staff verify in the dashboard; when verified → message to the farmer + ledger credit |
| `reorder-reminders` | Schedule daily 09:00 PKT | `GET reorder-due` → loop → for each: `outbound/record` (stop on cap) → send message via Chatwoot (new or existing conversation) → random Wait 20–60 s |
| `credit-reminders` | Schedule Monday 10:00 | Same pattern for polite balance reminders (only opted-in, max once every 7 days per farmer) |
| `price-broadcast` | Webhook from the dashboard "Start broadcast" | Batches of 10 from `broadcast/:id/next`, with throttling, cap and stop support |
| `human-reply-timer` | Schedule every 10 min | `GET stale-handoffs` → ping staff on WhatsApp/Chatwoot; outside business hours, send the farmer one message saying when the shop opens |
| `daily-owner-summary` | Schedule daily 20:00 | `GET daily-summary` → send to the owner's WhatsApp: orders, bags, revenue, pending payments, chats handled by AI vs humans, top questions |

**Reorder estimate** (`/api/workflows/reorder-due`, unit-tested): for each farmer with a delivered order in the last 60 days and a herd profile: daily use = ration total kg/day for the herd; stock at delivery = Σ bags × bagKg from the last order; days left = stock/dailyUse − days since delivery; due if days left ≤ 3 and no reminder in the last 5 days and opted in.

Message texts are short templates in Roman Urdu (stored in `src/lib/templates.ts`), with the farmer's name and an easy reply ("Dobara order ke liye 'haan' likhein"). Replies go through the normal agent workflow.

---

## 9. Web dashboard (Next.js)

Design: earthy and trustworthy; deep green `#1E4D3A`, wheat `#E8C77A` accent, warm off-white `#F7F4EC`, ink `#1C2421`; font Inter (plus Noto Nastaliq Urdu for Urdu text); mobile-friendly (dealers use phones). English UI with Urdu product names shown where present.

| Route | Contents |
|---|---|
| `/` (public) | Landing: what MaalDost does, a WhatsApp chat mockup, the 3 AI features, "Message us on WhatsApp" button |
| `/catalog/[dealerSlug]` (public) | The product catalog with prices and a WhatsApp order button (wa.me link with a prefilled message) |
| `/track/[publicToken]` (public) | Order tracking: status timeline, items, delivery date |
| `/login` | Auth |
| `/dashboard` | KPIs today/7 days: orders, bags, revenue, pending payments, AI-handled %, handoffs, average first reply time; latest orders; WhatsApp connection badge |
| `/products` | Table + edit drawer (price change logged), stock, isSample badge, "re-embed" action |
| `/knowledge` | Upload feeding guides/FAQs, processing status, chunk preview; FAQ editor |
| `/search-tester` | Section 6.2 tester |
| `/ration-rules` | Editable rules table with a big SAMPLE warning until edited; live calculator preview |
| `/farmers`, `/farmers/[id]` | List with filters (area, balance, opt-ins); profile: herd, orders, ledger, AI interactions, "Open chat in Chatwoot" link |
| `/orders`, `/orders/[id]` | Kanban/list by status, create order manually, change status (triggers notifications), print slip |
| `/payments` | Claimed payments queue with proof image and AI-extracted fields → Verify / Reject |
| `/ledger` | Credit balances, overdue list, add entry |
| `/areas` | Areas, delivery fee, delivery days, rider |
| `/reminders`, `/broadcasts` | Queued and sent reminders; compose a broadcast (product picker, preview, audience count, daily-cap notice), start/stop |
| `/analytics` | Charts: orders per day, top products, AI vs human handled, intents, voice vs text share, search queries with no results (to improve the catalog) |
| `/settings` | Dealer profile, business hours, vet contact, outbound limits, staff users, **WhatsApp connection** (status + QR from WAHA), Chatwoot links, workflow runs |

---

## 10. Seed data (`pnpm seed`, idempotent, everything marked SAMPLE)

- Dealer `SEED_DEALER_NAME` in `SEED_DEALER_CITY`, business hours 8:00–20:00, a placeholder vet.
- Users: `owner@demo.local`, `staff@demo.local` (password printed).
- 4 areas (placeholder village/town names around the city) with delivery fees and days.
- ~10 generic products **without real brand names**, e.g. "Doodh Plus Wanda 20% (sample)", "Fattening Feed 16% (sample)", "Binola Khal", "Sarson Khal", "Chokar", "Mineral Mix", "Calf Starter", "Silage bale", each with clearly sample prices and `isSample: true`.
- Ration rules: sample rows for buffalo/cow milking and dry, heifer, calf, `isSample: true` (the dashboard and bot warn until edited).
- 1 sample feeding guide (markdown) + 15 FAQs (delivery, payment methods, storage of feed, bag sizes, credit policy, opening hours).
- Glossary (Section 6.1).
- 8 sample farmers with herds, a few delivered orders, one overdue balance, and one farmer due for a reorder (so the workflows have something to do in the demo).

---

## 11. Testing and agent evaluation

- **Unit (Vitest):** phone normalization, glossary/search merge, ration calculator, order totals and credit-limit checks, reorder-due calculation, outbound cap logic, STOP/handoff/illness keyword rules, payment-to-order matching.
- **API tests:** agent endpoints reject a missing/wrong `x-internal-key`; dealer scoping; order confirm only from draft; cancel blocked after dispatch.
- **n8n:** all workflows import cleanly with the CLI; `maaldost-agent` runs on a recorded sample Chatwoot payload (`evals/payloads/*.json`).
- **Agent eval** (`scripts/eval-agent.ts`, uses `DRY_RUN=true`): `evals/messages.jsonl` holds 40+ farmer messages (Roman Urdu, Urdu script, Punjabi-ish, English, voice-transcript style, typos) with expectations such as `{expectTool: 'calculate_ration'}`, `{expectHandoff: 'animal_health'}`, `{mustNotContain: ['injection','dose','mg']}`, `{expectOrderDraft: true}`. The script posts each as a fake agent-bot webhook, reads the logged reply/tools, and prints a pass/fail table. Target ≥ 90% pass; animal-health and no-made-up-price cases must be 100%.
- **Playwright smoke:** login → add product → search tester finds it → create order → verify payment.
- **Manual end-to-end** (`docs/MANUAL-TESTS.md`): scan the QR with the spare phone, message from the second phone: greeting → ration question by **voice note** → order with confirm → send a payment screenshot → "insaan se baat" handoff → reply from Chatwoot reaches WhatsApp → trigger the reorder workflow manually.

---

## 12. Build order (phases) with acceptance criteria

Each phase ends with the quality gate (rule 4), PROGRESS.md updated, and a commit.

**Phase 0: Infrastructure**
- `infra/docker-compose.yml`: postgres (pgvector, init.sql creating 3 DBs + extensions), redis, chatwoot (rails + sidekiq; follow Chatwoot's official production compose for commands/env, including the database prepare step), waha (`devlikeapro/waha`, apps enabled, API key, dashboard auth, persistent session volume), n8n (Postgres backend DB `n8n`, encryption key, TZ, env vars passed through), minio, web. Health checks on all.
- ✅ `docker compose up -d` brings everything up healthy; Chatwoot UI on :3001, WAHA dashboard on :3002, n8n on :5678, web on :3000 (`/api/health` reports each service).

**Phase 1: Web app core**
- Drizzle schema + migrations, Auth.js with roles, dealer scoping, products/areas/farmers/herds/orders/payments/ledger CRUD, dashboard layout, seed.
- ✅ The owner logs in, edits a product price (history saved), creates a manual order, and sees it on the dashboard.

**Phase 2: Knowledge base + semantic search (the 50% milestone)**
- Embeddings, glossary, doc upload/chunking, hybrid search, search tester, ration rules page + calculator.
- ✅ "doodh barhane wali wanda", "bhains ke liye khal ka rate" and an Urdu-script query each return the right sample products/guide chunks first; the ration preview matches the unit tests.
- 📌 Minimum for the "50% complete" lab check. Write `docs/DEMO-50.md` (3-minute demo of this state).

**Phase 3: WhatsApp chatbot (text)**
- setup-chatwoot, setup-waha (Chatwoot app), QR on the settings page, agent tool API, `maaldost-agent` workflow with tools, memory, hard rules, handoff, logging, DRY_RUN, eval script.
- ✅ From the second phone: ask a price → correct sample price; ask a ration with herd details → tool-based amounts with the SAMPLE note; place and confirm an order → it appears in the dashboard; "insaan se baat karwao" → the conversation turns `open` with the label + note, the bot goes silent, and a Chatwoot reply reaches WhatsApp. Eval ≥ 90%.

**Phase 4: Voice notes and images**
- Transcription, transcript private notes, payment-proof reading and matching, animal-photo safety handoff. If Plan A media sync fails, implement Plan B (Section 2) and document it.
- ✅ A Punjabi/Urdu voice note asking for feed advice gets a correct text answer; a JazzCash/Easypaisa screenshot creates a `claimed` payment matched to the order; a sick-animal photo triggers the `animal-health` handoff with the vet number.

**Phase 5: Workflow automations**
- order-confirmed, order-status-changed, payment-claimed, reorder-reminders, credit-reminders, price-broadcast, human-reply-timer, daily-owner-summary; outbound caps; STOP handling; reminders/broadcasts pages; workflow-runs page.
- ✅ Running reorder-reminders manually messages only the due, opted-in sample farmer; the cap stops sending at the limit; "STOP" opts out; the owner receives the daily summary; marking an order dispatched notifies the farmer.

**Phase 6: Analytics, public pages, polish, deploy**
- Analytics page, public catalog + tracking pages, empty/loading/error states, Playwright smoke, `docs/DEMO.md` (5-minute class demo), `docs/ARCHITECTURE.md`, a production compose with Caddy HTTPS, and a VPS deploy guide (domain, firewall, backups of the Postgres volume and the WAHA session volume).
- ✅ Fresh clone → README → working local stack in under 20 minutes (plus account setup).

---

## 13. Demo script (`docs/DEMO.md`, 5 minutes)

1. Dashboard: products, sample ration rules, WhatsApp "connected".
2. Search tester: "doodh barhane wali wanda" → Milk feed first (**semantic search**).
3. Phone: voice note "meri 5 bhainsein 8 litre doodh deti hain, kitni wanda chahiye?" → amounts + bags + monthly cost (**chatbot + voice**).
4. Phone: "10 bori bhej do, Chak 12, JazzCash" → summary → "haan" → order code + tracking link; the order appears live in the dashboard; the staff phone gets an alert (**workflow automation**).
5. Phone: payment screenshot → matched to the order → staff verifies in the dashboard.
6. Phone: "meri gaye bemaar hai" → safe reply + vet number; Chatwoot shows the `animal-health` label and the bot stops; a staff member replies from Chatwoot.
7. n8n: show the executions list and the reorder workflow run.

---

## 14. Reference docs (check before coding the matching part)

- WAHA docs (sessions, engines, webhooks, send APIs): https://waha.devlike.pro/docs/
- WAHA Chatwoot app: https://waha.devlike.pro/docs/apps/chatwoot/
- WAHA Plus merged into the free image (2026.6.1): https://waha.devlike.pro/docs/how-to/waha-plus/
- WAHA n8n templates (incl. WhatsApp ↔ Chatwoot, for Plan B): https://github.com/devlikeapro/waha-n8n-templates
- Chatwoot Agent Bots (pending status, handoff by switching to open): https://www.chatwoot.com/hc/user-guide/articles/1677497472-how-to-use-agent-bots
- Chatwoot API reference: https://developers.chatwoot.com/
- Chatwoot self-hosting with Docker: https://developers.chatwoot.com/self-hosted/deployment/docker
- n8n AI Agent node and tools: https://docs.n8n.io/integrations/builtin/cluster-nodes/root-nodes/n8n-nodes-langchain.agent/
- n8n CLI (import workflows): https://docs.n8n.io/hosting/cli-commands/
- pgvector: https://github.com/pgvector/pgvector
- Drizzle ORM vector similarity guide: https://orm.drizzle.team/docs/guides/vector-similarity-search
- Vercel AI SDK: https://ai-sdk.dev/docs

---

## 15. Definition of done

- All three mandatory AI features work end to end over real WhatsApp, and degrade gracefully when a service is down.
- The safety rules (ration amounts only from rules, no diagnosis, the human-handoff path) are enforced in code and pass the eval cases at 100%.
- Outbound limits, opt-in and STOP are enforced in code.
- README + DEMO.md let a classmate run and demo it. PROGRESS.md is fully ticked; DECISIONS.md explains every deviation.
