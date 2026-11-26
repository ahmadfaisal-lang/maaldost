# Decisions log

Every place where the build plan was unspecified, or where the running software differed from the plan, with the reason.

## Versions actually running (checked against the live services)

| Service | Version | How checked |
|---|---|---|
| Chatwoot | 4.20.1 | `GET /api` on :3001 |
| WAHA | 2026.10.1, engine GOWS, tier CORE (Plus features merged) | `GET /api/version` with X-Api-Key |
| n8n | 2.48.8 | `n8n --version` in the container |
| Postgres | 16 + pgvector (`pgvector/pgvector:pg16`) | image |
| Next.js | 16.4.6 (App Router) | package.json |
| AI SDK | `ai` 7.x, `@ai-sdk/google` 4.x, `@ai-sdk/openai` 4.x | package.json |
| Drizzle | drizzle-orm 0.45.4, drizzle-kit 0.31 | package.json |

## Infrastructure

1. **Root `compose.yaml` includes `infra/docker-compose.yml`.** The plan puts the compose file in `infra/` but also says `docker compose up -d` should work. The root file sets the project name (`maaldost`) and includes the real file, so both `docker compose up -d` (root) and `docker compose -f infra/docker-compose.yml --env-file .env up -d` work.
2. **Host ports are configurable** (`WEB_PORT`, `CHATWOOT_PORT`, `WAHA_PORT`, `N8N_PORT`, `POSTGRES_PORT`, `REDIS_PORT`). Defaults follow the plan (3000/3001/3002/5678/5432/6379). On the build machine 3000, 5678 and 5432 were already taken by other projects, so the local `.env` uses web 3010, n8n 5679 and Postgres 5433. Containers always talk to each other on the internal names and ports.
3. **No MinIO.** The `minio/minio` image is no longer publicly pullable (Docker Hub returns "access denied"). The storage interface (`src/lib/storage.ts`) has two drivers: `local` (a Docker volume, files served to signed-in staff by `/api/files/...`) and `cloudinary`. The plan allows "local volume … or Cloudinary".
4. **WAHA image on ARM.** `devlikeapro/waha:latest` is amd64 only; Apple Silicon uses `devlikeapro/waha:arm`. Selected with `WAHA_IMAGE` in `.env`.
5. **Chatwoot DB prepare** runs as a one-shot `chatwoot-init` service (`rails db:chatwoot_prepare`); `chatwoot` and `chatwoot-sidekiq` wait for it to finish, following Chatwoot's production compose.
6. **The web container migrates itself on start** (`instrumentation.ts`, `AUTO_MIGRATE=true`), so a fresh `docker compose up` needs no manual migration step. On the host, `pnpm db:migrate` does the same.
7. **`.env` holds host-side URLs** (localhost:PORT) because `pnpm seed`, `pnpm setup:*` and `pnpm eval` run on the host. `infra/docker-compose.yml` overrides the URLs for containers (`postgres:5432`, `http://chatwoot:3000`, …).
8. **Dev server uses webpack** in `.claude/launch.json` (`next dev --webpack`) because Turbopack's file watcher failed on the build machine ("unable to start FSEvent stream"). `pnpm dev` still uses Next's default.

## Data model

9. **Extra tables** beyond Section 4: `broadcast_recipients` (per-farmer progress so a broadcast can be throttled, stopped and resumed), `handoffs` (who is waiting for a human, for the human-reply timer and the "average human reply" KPI), `search_logs` (analytics: top and zero-result queries).
10. **Extra columns:** `embedding_model` on every embedded row (so search never compares vectors from different models), `orders.summary_shown_at` (enforces "confirm only after the summary was shown"), `farmers.last_conversation_id` (where reminders are posted), `glossary.filter` (glossary terms carry `{animal, purpose, category}` filters).
11. **Money is whole rupees (integer)**; kg values are double precision.
12. **Order codes** come from a Postgres sequence `order_code_seq` starting at 1001 (`MD-1001`, `MD-1002`, …).
13. **Ledger semantics:** every confirmed order is a debit, every verified payment is a credit; balance = what the farmer owes. A cancelled confirmed order gets a reversing credit. This keeps JazzCash payments for cash orders from producing negative balances.
14. **Embedding dimension is fixed at 1536** by the migration (OpenAI `text-embedding-3-small`, or Gemini `gemini-embedding-001` with `outputDimensionality: 1536`).

## AI

15. **Offline mode.** With no embedding key the app uses deterministic local "hashing" embeddings (`local-hash-v1`: words + character trigrams, glossary-expanded). Search, the tester and the seed all work with zero API keys; adding a key and pressing "Re-embed everything" switches to real semantic vectors.
16. **Default models** (when `LLM_MODEL` etc. are empty): Google `gemini-flash-latest` for chat, vision and audio; OpenAI `gpt-5.4-mini` and `gpt-4o-mini-transcribe`. Aliases were picked so they keep working as versions roll.
17. **How-to boost.** Questions with "kaise / kyun / kab / how / why" boost guide and FAQ results (×1.35) and skip product filter boosts, so "wanda kaise rakhein" returns the storage guide, not a wanda bag.
18. **"ho gaye" ≠ "gaye" (cow).** Normalisation rewrites verb uses ("ho gaye", "chali gai") to "gayi" so they do not trigger the cow filter.

## Chatbot

19. **Pre-LLM pipeline lives in the API** (`POST /api/agent/inbound`): filter, dedupe, farmer context, voice/image handling, STOP / human / illness rules. It is deterministic and unit-tested; the plan allows "in the API or a Code node". n8n keeps the AI Agent, memory, tools and the branching.
20. **Replies go through `POST /api/agent/reply`**, which posts to Chatwoot with the bot token, honours `DRY_RUN`, logs to `ai_interactions`, adds labels, and applies a **second safety layer**: medicine/dose words are never sent (the reply becomes a vet handoff), and per-day feed amounts without a `calculate_ration` call are replaced by a question about the herd.
21. **No LLM key → graceful handoff.** If the LLM is not configured, the inbound endpoint hands the chat to staff with a polite message instead of failing.
22. **"START"** re-enables reminders after a STOP (the plan only specified STOP).
23. **Order drafts:** one open draft per farmer, updated in place while the farmer changes their mind; the draft's `say` text is the summary plus "Confirm karein? (haan / nahi)". Area and payment method are required to confirm; address falls back to the village.
24. **Seed farmers have placeholder phone numbers** (+92300000010x). Outbound messages only go to farmers who already have a Chatwoot conversation (they messaged first), so seed numbers are never messaged. Set `SEED_DEMO_FARMER_PHONE` to your test phone to make the reorder-due sample farmer yours.

## UI

25. **shadcn-style primitives are hand-written** (`src/components/ui`) with Tailwind v4 instead of running the shadcn CLI, to avoid pulling Radix for a handful of simple controls.
26. **Mutations use server actions**; the REST API in Section 5.1 exists too (same services) for scripts and integrations.
27. **Fonts load from Google Fonts at runtime** (`<link>` in the root layout) instead of `next/font`, so Docker builds do not need network access to fonts.
