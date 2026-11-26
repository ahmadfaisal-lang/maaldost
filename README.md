# MaalDost: "friend of your livestock"

WhatsApp AI assistant + web dashboard for **wanda (animal feed) dealers** and the **dairy farmers** who buy from them.
Farmers chat on WhatsApp in Urdu, Roman Urdu or Punjabi, by text or voice note. MaalDost answers from the dealer's own catalog and feeding guide, works out how much feed is needed (from the dealer's ration rules, never guessed), takes orders, reads payment screenshots, sends opted-in reminders, and hands the chat to a person in Chatwoot whenever needed.

**Stack:** Chatwoot + WAHA + n8n (required) · Next.js 16 · Postgres 16 + pgvector · Drizzle · Auth.js · Vercel AI SDK (Gemini or OpenAI) · Tailwind.

| Mandatory AI feature | Where |
|---|---|
| **Semantic search** | Hybrid pgvector + keyword search with a Roman Urdu/Urdu/Punjabi glossary, LLM query rewrite and Reciprocal Rank Fusion: `src/server/search.ts`, dashboard `/search-tester` |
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
2. Open **http://localhost:3000/settings/whatsapp** and scan the QR with the shop's spare phone (WhatsApp → Settings → Linked devices).
3. Message the shop's number from your second phone.

No phone yet? Simulate a farmer through Chatwoot's API (same path as a real WhatsApp message):

```bash
pnpm tsx scripts/simulate-farmer.ts "+923001234567" "binola khal ka rate kya hai?"
```

### Step by step (what setup.sh does)
```bash
cp .env.example .env            # fill the change-me values (openssl rand -hex 32)
pnpm install
docker compose up -d --build    # postgres, redis, chatwoot (+init, sidekiq), waha, n8n, web
pnpm db:migrate && pnpm seed    # SAMPLE dealer, products, ration rules, guide, FAQs, farmers, orders
bash scripts/bootstrap-chatwoot.sh   # Chatwoot account + admin + API token (replaces the onboarding screen)
pnpm setup:chatwoot             # API inbox "WhatsApp (WAHA)", agent bot "MaalDost AI" -> n8n, labels; writes ids/tokens to .env
docker compose up -d web n8n    # pick up the new tokens
pnpm setup:waha                 # WhatsApp session + WAHA Chatwoot app + inbox webhook
pnpm setup:n8n                  # credentials from .env, import + publish 9 workflows
```

### Developing the web app on the host
```bash
docker compose stop web
echo "MAALDOST_API_URL=http://host.docker.internal:3000" >> .env && docker compose up -d n8n
pnpm dev
```
(If Turbopack's file watcher fails on your machine, use `pnpm exec next dev --webpack`.)

---

## Services and ports

| Service | URL (local) | Login | Notes |
|---|---|---|---|
| MaalDost web | http://localhost:3000 | `owner@demo.local` / `demo1234` (also `staff@`, `rider@`) | `WEB_PORT` |
| Chatwoot | http://localhost:3001 | `CHATWOOT_ADMIN_EMAIL` / `CHATWOOT_ADMIN_PASSWORD` | shared inbox for staff and vet |
| WAHA | http://localhost:3002/dashboard | `WAHA_DASHBOARD_USERNAME` / `WAHA_DASHBOARD_PASSWORD` | WhatsApp HTTP API, engine GOWS |
| n8n | http://localhost:5678 | `N8N_OWNER_EMAIL` / `N8N_OWNER_PASSWORD` | workflows + executions |
| Postgres | localhost:5432 | postgres / `POSTGRES_PASSWORD` | DBs `maaldost`, `chatwoot`, `n8n` |
| Redis | localhost:6379 | | Chatwoot (db 0), WAHA apps (db 1) |

Every host port is configurable in `.env` if something else already uses it. Containers talk by service name (`http://chatwoot:3000`, `http://waha:3000`, `http://n8n:5678`, `http://web:3000`), so no tunnel is needed locally.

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
| `pnpm db:migrate` / `pnpm seed [-- --reset]` | migrations / SAMPLE data |
| `pnpm setup:chatwoot` / `pnpm setup:waha` / `pnpm setup:n8n` | integration setup |
| `pnpm tsx scripts/simulate-farmer.ts "+92…" "msg" ["msg" …]` | chat as a farmer without a phone |
| `bash scripts/replay-payload.sh evals/payloads/text.json` | replay a recorded Chatwoot payload into n8n (dry run) |
| `pnpm tsx scripts/search-check.ts ["query"]` | print hybrid search results for queries |
| `pnpm eval` | agent evaluation, 48 cases (`evals/messages.jsonl`) |
| `pnpm typecheck` · `pnpm lint` · `pnpm test` · `pnpm test:e2e` | quality gate (unit + API tests; Playwright smoke) |

## Safety (enforced in code, not just prompts)
- **Feed amounts** only from the deterministic ration calculator (`src/lib/ration.ts`) over the dealer's rules. While rules are SAMPLE, every answer says so. Replies with per-day kg amounts and no `calculate_ration` call are replaced by a question about the herd.
- **No diagnosis or medicine advice.** Illness words (Roman Urdu, Urdu, English: bemaar, bukhar, dast, phool gayi, khoon, oxytocin, injection…) and sick-animal photos go straight to a human/vet with the vet's number; an LLM reply containing medicine/dose language is blocked and turned into a vet handoff.
- **WhatsApp ban risk:** outbound only to opted-in farmers who have messaged the shop before, a daily cap with an advisory lock, random 20–60 s gaps, no links in first-contact messages, instant STOP / "band karo" (START re-enables).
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
app/                      Next.js App Router: (public) landing/catalog/track, (dashboard) pages, api/
  api/agent/*             tool API for the n8n agent (x-internal-key)
  api/workflows/*         API for scheduled/event n8n workflows (x-internal-key)
src/db/                   Drizzle schema, migrations, seed (SAMPLE data, glossary)
src/lib/                  pure logic (ration, rules, search-core, phone, orders, outbound-core…) + clients (chatwoot, waha, ai, storage)
src/server/               services used by route handlers and server actions
infra/                    docker-compose.yml, docker-compose.prod.yml, Caddyfile, postgres/init.sql
n8n/workflows/            generated, importable workflow JSON (scripts/build-n8n-workflows.ts)
scripts/                  setup, bootstrap, eval, simulation scripts
evals/                    agent eval cases + sample Chatwoot payloads
tests/                    unit (vitest), api (vitest), e2e (Playwright)
```
