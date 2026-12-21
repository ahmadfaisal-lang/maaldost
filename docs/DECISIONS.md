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

## Integration findings (verified against the running services)

28. **Chatwoot blocks private-network webhooks.** Chatwoot 4.20's `SafeFetch` (ssrf_filter) refused `http://n8n:5678/...` and `http://waha:3000/...` ("Hostname has no public ip addresses"). Fixed with `SAFE_FETCH_ALLOW_PRIVATE_NETWORK=true` on the Chatwoot containers. Only admins can configure webhooks, so the risk is acceptable for a single-tenant install.
29. **WAHA's Chatwoot app does not set the inbox webhook.** Its dashboard shows the URL for you to paste. `scripts/setup-waha.ts` sets the Chatwoot inbox `webhook_url` to `http://waha:3000/webhooks/chatwoot/{session}/{appId}` (path read from WAHA's OpenAPI at `/-json`).
30. **WAHA app config:** `conversations.status = ["open","pending"]`, so a resolved chat makes WAHA open a new (pending) conversation and the bot answers again. `linkPreview: OFF`, `locale: en-US`.
31. **Chatwoot bootstrap without the UI:** `rails runner` creates the account/admin and reads the user's access token, so setup is scriptable end to end. The manual route is documented in `docs/SETUP-CHATWOOT.md`.
32. **n8n workflows are generated, not hand-exported.** `scripts/build-n8n-workflows.ts` writes the JSON (node types/versions from `n8n export:nodes` on 2.48.8: AI Agent 3.1, HTTP Request (Tool) 4.2, IF 2.2, Switch 3.2, Split in Batches 3, Wait 1.1, Postgres Chat Memory 1.3, Gemini chat 1 / OpenAI chat 1.2). IDs are fixed so re-imports update in place. `scripts/import-n8n.sh` creates the owner, imports credentials built from `.env` (no manual credential step), imports and **publishes** (n8n 2.x replaced `update:workflow --active`) and recreates the container so webhooks register.
33. **`$env` in n8n.** `N8N_BLOCK_ENV_ACCESS_IN_NODE=false`; the workflows read `MAALDOST_API_URL`, `INTERNAL_API_KEY`, gap settings from `$env` (set in compose). LLM and Postgres use n8n credentials.
34. **Webhook responds immediately** (`responseMode: onReceived`) so Chatwoot's webhook timeout never fires while the agent thinks.
35. **Chat memory table** `n8n_chat_histories` lives in the `n8n` database.
36. **Event workflows stay linear.** The API builds every text (templates in one place) and sends `farmerText`, `staffText`, `noteText`, `notifyFarmer` in the event payload; n8n calls `/api/workflows/chatwoot/note`, `/staff-alert` (WAHA sendText, DRY_RUN-aware) and `/outbound/deliver` (with a `skip` flag) so no branch/merge logic is needed.
37. **Per-message agent runs are logged in `ai_interactions`, not `workflow_runs`** (one row per message would flood it). Agent errors are recorded in `workflow_runs`. Every other workflow writes start/end runs.
38. **Manual triggers.** Scheduled workflows also have a Manual Trigger and an Execute Workflow Trigger, so they can be run from the editor and from `n8n execute --id=…` (the CLI needs the latter). Running the CLI inside the container needs `-e N8N_RUNNERS_BROKER_PORT=5690` because the task broker port 5679 is already used by the running n8n.
39. **Split in Batches re-entry.** The broadcast loop fetches the next 10 after each batch; the loop node resets with `reset = {{ $prevNode.name === 'Has recipients?' }}` (v3 keeps its state after "done").
40. **No unsolicited first contact.** Besides opt-in and the cap, `outbound/record` refuses farmers who never messaged the shop (`never_messaged`), so a broadcast never spends the daily cap on numbers WhatsApp would treat as cold outreach.
41. **Order confirmation proof.** The `confirm_order` tool sends the farmer's actual latest message (from the Preprocess node), not text written by the LLM; the API requires a draft whose summary was shown and a clear yes.
42. **Extra illness/medicine words:** oxytocin, hormone, BST, "doodh utarne ka": common unsafe questions that must go to a vet.
43. **Drizzle pitfall fixed:** in single-table selects Drizzle renders `${orders.id}` as an unqualified `"id"`, which inside a correlated subquery binds to the inner table. All correlated subqueries now use `"orders"."id"` / `"farmers"."id"` explicitly.
44. **Plan A works; Plan B not needed so far.** Text messages were verified end to end through Chatwoot's API inbox (the same inbox WAHA writes to) with `scripts/simulate-farmer.ts`. Voice notes and images arrive from WAHA as Chatwoot attachments; downloading them uses the internal Chatwoot URL (`fetchRemoteFile` rewrites the public prefix). Real-phone media sync is the one check left for a human (docs/MANUAL-TESTS.md steps 3 and 6); if it fails, follow plan Section 2 Plan B with WAHA's n8n templates.
45. **Eval without a key:** `pnpm eval` runs the rule-based cases (health, human, STOP) and marks LLM cases SKIP when no LLM key is configured; eval farmers (`+9239900…`) are deleted afterwards unless `--keep`.
46. **Playwright** locates `<select>`s by `name`: a wrapping `<label>` puts the selected option's text into the select's accessible name.
47. **Bot failure path:** if n8n is down, Chatwoot itself opens the conversation for humans (built-in agent-bot failure handling), which matches the graceful-degradation rule.

## MERN rewrite (December 2026)

The owner asked for a MERN stack. The app was rewritten from Next.js + Postgres/pgvector + Drizzle to MongoDB + Express + React + Node with the same features and the same API. Items 6, 8, 12, 25–26 and 43 above describe the old stack.

48. **Same API, so n8n is unchanged.** Every `/api/agent/*`, `/api/workflows/*` and dashboard REST path, header and response shape stayed the same; the n8n workflows, Chatwoot agent bot and WAHA wiring needed no change.
49. **MongoDB in Docker on host port 27018** (`MONGO_PORT`), so it never clashes with a locally installed mongod on 27017. Postgres stays only for Chatwoot and n8n (`init.sql` no longer creates a `maaldost` database).
50. **Vector search in the app.** Local MongoDB has no vector index (Atlas Vector Search is cloud-only), so cosine similarity is computed in the API over the dealer's embeddings. A dealer has hundreds of items, so this is fast; trigram/prefix ranking replaces `pg_trgm`/`tsvector`, and RRF is unchanged.
51. **No transactions needed.** Order confirm/cancel, payment verify and message dedupe use single atomic updates guarded on the current state or unique indexes; the outbound daily cap is an atomic per-day counter. The API tests run these under concurrency (one confirm wins, cap never exceeded, duplicate deliveries ignored).
52. **Order items are embedded** in the order document (they are always read and written with their order).
53. **Auth:** Auth.js was replaced with a signed httpOnly JWT cookie plus a per-request user lookup (removed users and role changes apply immediately). Login keeps the 10-failures-per-15-minutes throttle.
54. **One process in production.** esbuild bundles the API to `dist/server.mjs`, Vite builds the client to `client/dist`, and Express serves both. In development `pnpm dev` runs Express (tsx watch, `API_PORT`) and Vite (`WEB_PORT`, proxying `/api`).
55. **Dashboard pages are lazy-loaded**, so Recharts loads only on the Analytics page.
