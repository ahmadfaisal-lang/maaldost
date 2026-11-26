# Build progress

Source of truth for resuming work. Plan: `MAALDOST_BUILD_PLAN.md`. Decisions: `docs/DECISIONS.md`.

## Phase 0: Infrastructure
- [x] `infra/docker-compose.yml`: postgres (pgvector) + init.sql (3 DBs + extensions), redis, chatwoot (init + web + sidekiq), waha (apps, API key, dashboard auth, session volume), n8n (Postgres backend), web; health checks on all
- [x] Root `compose.yaml` so `docker compose up -d` works from the repo root
- [x] `.env.example`
- [x] `/api/health` reports every service
- [x] All containers healthy (postgres, redis, chatwoot, chatwoot-sidekiq, waha, n8n)

## Phase 1: Web app core
- [x] Drizzle schema + migration (24 tables, HNSW / GIN / trigram indexes)
- [x] Auth.js credentials with roles owner / staff / rider, dealer scoping
- [x] CRUD services + REST API: products (price history), areas, farmers (+ herds), orders (+ transitions), payments (verify/reject), ledger, users
- [x] Dashboard layout (sidebar, WhatsApp + LLM status badges), KPIs, latest orders
- [x] Seed (`pnpm seed`, idempotent, `--reset`)
- [x] ✅ Owner logs in, edits a price (history saved), creates a manual order, sees it on the dashboard (checked in the browser)

## Phase 2: Knowledge base + semantic search (50% milestone)
- [x] Embeddings (OpenAI / Gemini / offline local-hash fallback), re-embed on change, "re-embed everything"
- [x] Glossary (seeded, dealer-extendable), normalisation, filter extraction
- [x] Doc upload (md/txt/PDF via unpdf/image via vision) → heading-aware chunking → embedding
- [x] Hybrid search: pgvector cosine + tsvector + pg_trgm, LLM rewrite (cached 24 h), RRF, filter boost, how-to boost
- [x] Search tester page
- [x] Ration rules page with SAMPLE warning and live calculator preview
- [x] ✅ "doodh barhane wali wanda", "bhains ke liye khal ka rate" and an Urdu-script query return the right products first (`pnpm tsx scripts/search-check.ts`)
- [ ] `docs/DEMO-50.md`

## Phase 3: WhatsApp chatbot (text)
- [x] Agent tool API (`/api/agent/*`) incl. inbound pipeline, reply guard, failure path
- [ ] `scripts/bootstrap-chatwoot.sh` (account, admin, token)
- [ ] `scripts/setup-chatwoot.ts` (inbox, agent bot, labels)
- [ ] `scripts/setup-waha.ts` (session + Chatwoot app)
- [ ] `n8n/workflows/maaldost-agent.json` + `scripts/import-n8n.sh`
- [ ] `scripts/eval-agent.ts` + `evals/messages.jsonl` (40+)
- [ ] End-to-end check through Chatwoot (API inbox simulation)

## Phase 4: Voice notes and images
- [x] Transcription + transcript private note (in the inbound pipeline)
- [x] Payment-proof reading → claimed payment matched to an order
- [x] Animal photo with health concern → animal_health handoff
- [ ] Verify Plan A media sync with a real phone (manual, see docs/MANUAL-TESTS.md)

## Phase 5: Workflow automations
- [x] Workflow API: reorder-due, credit-due, daily-summary, broadcast next, outbound record/deliver (cap), stale-handoffs, runs
- [x] Reminders, broadcasts and workflow-runs pages
- [ ] n8n workflows: order-confirmed, order-status-changed, payment-claimed, payment-verified, reorder-reminders, credit-reminders, price-broadcast, human-reply-timer, daily-owner-summary

## Phase 6: Analytics, public pages, polish, deploy
- [x] Analytics page (orders/day, top products, AI vs human, intents, voice vs text, zero-result queries)
- [x] Public landing, catalog, tracking pages; empty / loading / error states
- [ ] Playwright smoke
- [ ] Dockerfile + production compose with Caddy, VPS deploy guide
- [ ] docs: DEMO.md, ARCHITECTURE.md, MANUAL-TESTS.md, SETUP-CHATWOOT.md, agent-prompt.md; README

## Quality gate (last run)
- typecheck ✅ · lint ✅ · unit tests ✅ (110) · `docker compose ps` all healthy ✅
