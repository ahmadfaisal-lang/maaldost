#!/usr/bin/env bash
# One-command local setup for MaalDost. Safe to re-run (every step is idempotent).
#   bash scripts/setup.sh
# Steps: .env with fresh secrets -> pnpm install -> docker compose up -> migrate + seed -> Chatwoot bootstrap
#        -> Chatwoot inbox/bot/labels -> WAHA session + Chatwoot app -> n8n credentials + workflows.
set -euo pipefail
cd "$(dirname "$0")/.."

say() { printf "\n\033[1;32m▶ %s\033[0m\n" "$*"; }
get() { grep -E "^$1=" .env | head -1 | cut -d= -f2- | sed -e 's/[[:space:]]*#.*$//' -e 's/^"//' -e 's/"$//'; }
set_env() { if grep -qE "^$1=" .env; then sed -i.bak -E "s|^$1=.*|$1=$2|" .env && rm -f .env.bak; else echo "$1=$2" >> .env; fi; }

command -v docker >/dev/null || { echo "Docker is required"; exit 1; }
command -v pnpm >/dev/null || { echo "pnpm is required (corepack enable)"; exit 1; }

# 1. .env
if [ ! -f .env ]; then
  say "Creating .env with fresh secrets"
  cp .env.example .env
  rnd() { openssl rand -hex "$1"; }
  PG=$(rnd 12)
  set_env AUTH_SECRET "$(rnd 32)"
  set_env INTERNAL_API_KEY "$(rnd 24)"
  set_env POSTGRES_PASSWORD "$PG"
  set_env CHATWOOT_SECRET_KEY_BASE "$(rnd 64)"
  set_env CHATWOOT_ADMIN_PASSWORD "Md-$(rnd 6)-A1!"
  WK=$(rnd 16); set_env WAHA_API_KEY "$WK"; set_env WAHA_API_KEY_PLAIN "$WK"
  set_env WAHA_DASHBOARD_PASSWORD "$(rnd 8)"
  set_env N8N_ENCRYPTION_KEY "$(rnd 24)"
  set_env N8N_OWNER_PASSWORD "Md$(rnd 6)A1"
  case "$(uname -m)" in arm64|aarch64) set_env WAHA_IMAGE devlikeapro/waha:arm;; esac
  echo "  Edit .env to add GOOGLE_GENERATIVE_AI_API_KEY or OPENAI_API_KEY (the chatbot needs one), then re-run."
fi
# keep host-side URLs consistent with the chosen ports
WEB_PORT=$(get WEB_PORT); WEB_PORT=${WEB_PORT:-3000}
MGP=$(get MONGO_PORT); MGP=${MGP:-27018}
set_env MONGODB_URI "mongodb://localhost:${MGP}/maaldost"
# a public APP_URL (tracking links in WhatsApp use it) is kept; only an empty or localhost one follows the port
case "$(get APP_URL)" in ""|http://localhost*|http://127.0.0.1*) set_env APP_URL "http://localhost:${WEB_PORT}" ;; esac
set_env CHATWOOT_URL "http://localhost:$(get CHATWOOT_PORT | sed 's/^$/3001/')"
set_env WAHA_URL "http://localhost:$(get WAHA_PORT | sed 's/^$/3002/')"
set_env N8N_URL "http://localhost:$(get N8N_PORT | sed 's/^$/5678/')"

# 2. deps
say "Installing Node dependencies"
pnpm install --frozen-lockfile

# 3. stack
say "Starting Docker services (first run downloads ~4 GB of images)"
docker compose up -d --build
wait_healthy() {
  for i in $(seq 1 120); do
    if [ "$(docker compose ps "$1" --format '{{.Health}}' 2>/dev/null)" = "healthy" ]; then echo "  ✓ $1"; return 0; fi
    sleep 3
  done
  echo "  ✗ $1 did not become healthy (docker compose logs $1)"; return 1
}
for s in mongo postgres redis chatwoot waha n8n web; do wait_healthy "$s"; done

# 4. database
say "Seeding MongoDB (SAMPLE data)"
pnpm -s db:sync
pnpm -s seed

# 5. Chatwoot
say "Chatwoot account, inbox, agent bot and labels"
bash scripts/bootstrap-chatwoot.sh
pnpm -s setup:chatwoot
docker compose up -d web n8n >/dev/null 2>&1   # pick up the new tokens
wait_healthy web; wait_healthy n8n

# 6. WAHA
say "WhatsApp session + WAHA Chatwoot app"
pnpm -s setup:waha

# 7. n8n
say "n8n credentials and workflows"
bash scripts/import-n8n.sh

cat <<EOF

$(printf "\033[1;32m✓ MaalDost is running\033[0m")
  Dashboard   http://localhost:${WEB_PORT}        owner@demo.local / $(get SEED_PASSWORD)
  WhatsApp QR http://localhost:${WEB_PORT}/settings/whatsapp   (scan with the shop's spare phone)
  Chatwoot    $(get CHATWOOT_PUBLIC_URL)        $(get CHATWOOT_ADMIN_EMAIL) / (CHATWOOT_ADMIN_PASSWORD in .env)
  n8n         $(get N8N_URL)        $(get N8N_OWNER_EMAIL) / (N8N_OWNER_PASSWORD in .env)
  WAHA        http://localhost:$(get WAHA_PORT | sed 's/^$/3002/')/dashboard   $(get WAHA_DASHBOARD_USERNAME) / (WAHA_DASHBOARD_PASSWORD in .env)
After adding/changing an AI key: re-run this script, then Knowledge base -> "Re-embed everything".
Try it without a phone:  pnpm tsx scripts/simulate-farmer.ts "+923001234567" "meri gaye bemaar hai"
EOF
