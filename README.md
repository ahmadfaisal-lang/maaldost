# MaalDost: "friend of your livestock"

WhatsApp AI assistant + web dashboard for **wanda (animal feed) dealers** and the **dairy farmers** who buy from them.
Farmers chat on WhatsApp in Urdu, Roman Urdu or Punjabi, by text or voice note. MaalDost answers from the dealer's own catalog and feeding guide, works out how much feed is needed (from the dealer's ration rules, never guessed), takes orders, reads payment screenshots, sends opted-in reminders, and hands the chat to a person in Chatwoot whenever needed.

**Stack:** MERN (**M**ongoDB 8 + Mongoose · **E**xpress 5 · **R**eact 19 with Vite and React Router · **N**ode 22) · Chatwoot + WAHA + n8n (required) · Vercel AI SDK (Gemini or OpenAI) · Tailwind. Postgres and Redis run only because Chatwoot and n8n need them.

| Mandatory AI feature | Where |
|---|---|
| **Semantic search** | Hybrid vector + keyword search with a Roman Urdu/Urdu/Punjabi glossary, LLM query rewrite and Reciprocal Rank Fusion: `server/services/search.ts`, dashboard `/search-tester` |
| **Chatbot** | WAHA → Chatwoot → n8n AI Agent (memory + 10 tools) → MaalDost API: `n8n/workflows/maaldost-agent.json`, `app/api/agent/*` |
| **Workflow automation** | 9 n8n workflows (orders, payments, reminders, broadcasts, human-reply timer, owner summary): `n8n/workflows/*.json` |

---

## Quick start (local, ~15 minutes + downloads)

Prerequisites: Docker (6 GB RAM free), Node 22+, pnpm (`corepack enable`), and for the chatbot a **Gemini** or **OpenAI** API key. For WhatsApp: a spare SIM/phone for the shop and a second phone to play the farmer.

```bash
bash scripts/setup.sh
```

That one script (safe to re-run): creates `.env` with fresh secrets → installs packages → `docker compose up -d --build` → migrates and seeds SAMPLE data → creates the Chatwoot account, inbox, agent bot and labels → creates the WhatsApp session and WAHA's Chatwoot app → imports and publishes the n8n workflows. It prints every URL and login at the end.

Then:
1. Put your `GOOGLE_GENERATIVE_AI_API_KEY` (or `OPENAI_API_KEY` + `LLM_PROVIDER=openai`) in `.env`, and run `bash scripts/setup.sh` again (it re-imports the n8n credentials and restarts the containers that read the key).
2. Open **http://localhost:3000/settings/whatsapp** (or your `WEB_PORT`) and scan the QR with the shop's spare phone (WhatsApp → Settings → Linked devices).
3. Message the shop's number from your second phone.

No phone yet? Simulate a farmer through Chatwoot's API (same path as a real WhatsApp message):

```bash
pnpm tsx scripts/simulate-farmer.ts "+923001234567" "binola khal ka rate kya hai?"
```

### Step by step (what setup.sh does)
```bash
cp .env.example .env            # fill the change-me values (openssl rand -hex 32)
pnpm install
docker compose up -d --build    # mongo, postgres, redis, chatwoot (+init, sidekiq), waha, n8n, web
pnpm db:sync && pnpm seed       # Mongo indexes + SAMPLE dealer, products, ration rules, guide, FAQs, farmers, orders
bash scripts/bootstrap-chatwoot.sh   # Chatwoot account + admin + API token (replaces the onboarding screen)
pnpm setup:chatwoot             # API inbox "WhatsApp (WAHA)", agent bot "MaalDost AI" -> n8n, labels; writes ids/tokens to .env
docker compose up -d web n8n    # pick up the new tokens
pnpm setup:waha                 # WhatsApp session + WAHA Chatwoot app + inbox webhook
pnpm setup:n8n                  # credentials from .env, import + publish 9 workflows
```

### Developing the web app on the host
```bash
docker compose stop web
echo "MAALDOST_API_URL=http://host.docker.internal:4000" >> .env && docker compose up -d n8n
pnpm dev        # Express API on API_PORT (4000, tsx watch) + Vite on WEB_PORT, which proxies /api to Express
```
`pnpm build` builds the React client into `client/dist` and bundles the API into `dist/server.mjs`; `pnpm start` serves both from one Node process (that is what the Docker image runs).

---

## Services and ports

| Service | URL (local) | Login | Notes |
|---|---|---|---|
| MaalDost web | http://localhost:3000 | `owner@demo.local` / `demo1234` (also `staff@`, `rider@`) | `WEB_PORT` |
| Chatwoot | http://localhost:3001 | `CHATWOOT_ADMIN_EMAIL` / `CHATWOOT_ADMIN_PASSWORD` | shared inbox for staff and vet |
| WAHA | http://localhost:3002/dashboard | `WAHA_DASHBOARD_USERNAME` / `WAHA_DASHBOARD_PASSWORD` | WhatsApp HTTP API, engine GOWS |
| n8n | http://localhost:5678 | `N8N_OWNER_EMAIL` / `N8N_OWNER_PASSWORD` | workflows + executions |
| MongoDB | localhost:27018 | (no auth, bound to 127.0.0.1) | the app's database `maaldost`; `MONGO_PORT` (27018 so it never clashes with a local mongod) |
| Postgres | localhost:5432 | postgres / `POSTGRES_PASSWORD` | Chatwoot and n8n only (DBs `chatwoot`, `n8n`) |
| Redis | localhost:6379 | | Chatwoot (db 0), WAHA apps (db 1) |

Every host port is configurable in `.env` if something else already uses it. Containers talk by service name (`mongodb://mongo:27017`, `http://chatwoot:3000`, `http://waha:3000`, `http://n8n:5678`, `http://web:3000`), so no tunnel is needed locally.

## Environment variables

See `.env.example` (every variable is commented). The important ones:

| Variable | Purpose |
|---|---|
| `LLM_PROVIDER`, `GOOGLE_GENERATIVE_AI_API_KEY` / `OPENAI_API_KEY`, `LLM_MODEL` | chatbot, vision (payment screenshots), transcription, query rewrite |
| `EMBEDDING_PROVIDER` (`openai` / `google` / `local`) | `local` = offline hashing embeddings, search works with no key |
| `INTERNAL_API_KEY` | n8n ↔ MaalDost API (`x-internal-key`) |
| `DRY_RUN` | `true` = replies are logged, not sent (evals) |
| `CHATWOOT_*` | written by `bootstrap-chatwoot.sh` and `setup:chatwoot` |
| `WAHA_*`, `WAHA_IMAGE` | WAHA API key, dashboard login; `devlikeapro/waha:arm` on Apple Silicon |
| `OUTBOUND_DAILY_LIMIT`, `OUTBOUND_MIN/MAX_GAP_SECONDS` | WhatsApp ban-risk limits (enforced in code) |
| `STAFF_WHATSAPP_NUMBERS`, `OWNER_WHATSAPP_NUMBER` | order alerts, stale-handoff pings, daily summary |
| `SEED_DEMO_FARMER_PHONE` | gives the "due for reorder" sample farmer your test phone |

## Scripts

| Command | What it does |
|---|---|
| `bash scripts/setup.sh` | everything above, idempotent |
| `pnpm dev` / `pnpm build` / `pnpm start` | API + React dev servers / production build / serve the build |
| `pnpm db:sync` / `pnpm seed [-- --reset]` | create MongoDB indexes / SAMPLE data |
| `pnpm setup:chatwoot` / `pnpm setup:waha` / `pnpm setup:n8n` | integration setup |
| `pnpm tsx scripts/simulate-farmer.ts "+92…" "msg" ["msg" …]` | chat as a farmer without a phone |
| `pnpm tsx scripts/simulate-group.ts "Group" "Name|+92…|msg" […]` | chat as members of a WhatsApp group without phones |
| `bash scripts/replay-payload.sh evals/payloads/text.json` | replay a recorded Chatwoot payload into n8n (dry run) |
| `pnpm tsx scripts/search-check.ts ["query"]` | print hybrid search results for queries |
| `pnpm eval` | agent evaluation, 48 cases (`evals/messages.jsonl`) |
| `pnpm typecheck` · `pnpm lint` · `pnpm test` · `pnpm test:e2e` | quality gate (unit + API tests; Playwright smoke) |

## Safety (enforced in code, not just prompts)
- **Feed amounts** only from the deterministic ration calculator (`shared/ration.ts`) over the dealer's rules. While rules are SAMPLE, every answer says so. Replies with per-day kg amounts and no `calculate_ration` call are replaced by a question about the herd.
- **No diagnosis or medicine advice.** Illness words (Roman Urdu, Urdu, English: bemaar, bukhar, dast, phool gayi, khoon, oxytocin, injection…) and sick-animal photos go straight to a human/vet with the vet's number; an LLM reply containing medicine/dose language is blocked and turned into a vet handoff.
- **WhatsApp ban risk:** outbound only to opted-in farmers who have messaged the shop before, a daily cap with an advisory lock, random 20–60 s gaps, no links in first-contact messages, instant STOP / "band karo" (START re-enables).
- **WhatsApp groups** (`GROUP_REPLIES=true`, default): the bot answers each member as their own farmer (sender from WAHA's `👥 *Name (number)*` header, LIDs resolved through WAHA), starts replies with their name, keeps one chat memory per member, never shares balance/credit/payment details in the group, and sends order, payment and reminder messages to the farmer privately. A handoff opens the whole group conversation for staff. `GROUP_REPLIES=false` = private chats only.
- **Channel-agnostic:** the AI only talks to Chatwoot. Moving to the official WhatsApp Business API means swapping the Chatwoot inbox.

## Docs
- `docs/ARCHITECTURE.md`: components, message path, data model, workflows
- `docs/DEMO.md`: 5-minute class demo · `docs/DEMO-50.md`: 3-minute 50% milestone demo
- `docs/MANUAL-TESTS.md`: end-to-end test with two phones
- `docs/SETUP-CHATWOOT.md`: Chatwoot details (automated bootstrap + manual alternative)
- `docs/DEPLOY.md`: VPS deployment with Caddy HTTPS, firewall, backups
- `docs/agent-prompt.md`: the agent's system prompt (single source for the n8n workflow)
- `docs/DECISIONS.md`: every deviation from the plan and why · `docs/PROGRESS.md`: build checklist

## Project layout
```
client/                   React 19 + Vite + React Router SPA
  src/pages/              public (landing, catalog, track, login) and dashboard pages
  src/lib/                api client, data hooks, form actions, session
server/                   Express 5 API (Node 22)
  routes/agent.ts         /api/agent/*: tool API for the n8n agent (x-internal-key)
  routes/workflows.ts     /api/workflows/*: scheduled/event n8n workflows (x-internal-key)
  routes/dashboard.ts     REST API for the dashboard (session cookie, role-checked)
  routes/views.ts         /api/views/*: one read per dashboard page
  db/                     Mongoose models, connection, seed (SAMPLE data, glossary)
  services/               business logic used by every route
  lib/                    config + clients (chatwoot, waha, ai, storage)
shared/                   pure logic used by server and client (ration, rules, search ranking, phone, format…)
infra/                    docker-compose.yml, docker-compose.prod.yml, Caddyfile, postgres/init.sql (Chatwoot + n8n DBs)
n8n/workflows/            generated, importable workflow JSON (scripts/build-n8n-workflows.ts)
scripts/                  setup, bootstrap, eval, simulation scripts
evals/                    agent eval cases + sample Chatwoot payloads
tests/                    unit (vitest), api (vitest), e2e (Playwright)
```
