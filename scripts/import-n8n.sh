#!/usr/bin/env bash
# Imports MaalDost's n8n credentials and workflows, publishes (activates) them and restarts n8n.
# Idempotent: re-run after changing .env (e.g. adding an LLM key) or the workflows.
#   bash scripts/import-n8n.sh            (or: pnpm setup:n8n)
#
# Credentials are created from .env (no manual step):
#   - "MaalDost Gemini"  (googlePalmApi, GOOGLE_GENERATIVE_AI_API_KEY)  when LLM_PROVIDER=google
#   - "MaalDost OpenAI"  (openAiApi, OPENAI_API_KEY)                    when LLM_PROVIDER=openai
#   - "MaalDost n8n Postgres (chat memory)" (postgres, n8n database)
# Everything else the workflows need is read with {{ $env.* }} (set in infra/docker-compose.yml).
set -euo pipefail
cd "$(dirname "$0")/.."
[ -f .env ] || { echo "Create .env first"; exit 1; }

get() { grep -E "^$1=" .env | head -1 | cut -d= -f2- | sed -e 's/[[:space:]]*#.*$//' -e 's/^"//' -e 's/"$//'; }
N8N_PORT=$(get N8N_PORT); N8N_PORT=${N8N_PORT:-5678}
N8N="http://localhost:${N8N_PORT}"

echo "→ generating workflow JSON from scripts/build-n8n-workflows.ts"
pnpm -s exec tsx scripts/build-n8n-workflows.ts

echo "→ n8n owner account"
OWNER_EMAIL=$(get N8N_OWNER_EMAIL); OWNER_PASS=$(get N8N_OWNER_PASSWORD)
if [ -n "$OWNER_EMAIL" ] && [ -n "$OWNER_PASS" ]; then
  code=$(curl -s -o /dev/null -w '%{http_code}' -X POST "$N8N/rest/owner/setup" -H 'content-type: application/json' \
    --data "{\"email\":\"$OWNER_EMAIL\",\"firstName\":\"MaalDost\",\"lastName\":\"Owner\",\"password\":\"$OWNER_PASS\"}" || true)
  case "$code" in
    200) echo "  ✓ owner created ($OWNER_EMAIL)";;
    *) echo "  • owner already set up (or n8n not ready: HTTP $code)";;
  esac
fi

echo "→ credentials"
PROVIDER=$(get LLM_PROVIDER); PROVIDER=${PROVIDER:-google}
PGPASS=$(get POSTGRES_PASSWORD)
python3 - "$PROVIDER" "$(get GOOGLE_GENERATIVE_AI_API_KEY)" "$(get OPENAI_API_KEY)" "$PGPASS" > n8n/credentials.generated.json <<'PY'
import json, sys
provider, gkey, okey, pg = sys.argv[1:5]
creds = [{
  "id": "mdPostgresCred01", "name": "MaalDost n8n Postgres (chat memory)", "type": "postgres",
  "data": {"host": "postgres", "port": 5432, "database": "n8n", "user": "postgres", "password": pg, "ssl": "disable", "allowUnauthorizedCerts": False, "sshTunnel": False},
}]
creds.append({"id": "mdGeminiCred0001", "name": "MaalDost Gemini", "type": "googlePalmApi",
              "data": {"host": "https://generativelanguage.googleapis.com", "apiKey": gkey or "missing-set-GOOGLE_GENERATIVE_AI_API_KEY"}})
creds.append({"id": "mdOpenAiCred0001", "name": "MaalDost OpenAI", "type": "openAiApi",
              "data": {"apiKey": okey or "missing-set-OPENAI_API_KEY", "url": "https://api.openai.com/v1"}})
print(json.dumps(creds, indent=2))
if (provider == "google" and not gkey) or (provider == "openai" and not okey):
    print(f"  ! no API key for LLM_PROVIDER={provider}: the chatbot will hand every chat to staff until you add one and re-run this script", file=sys.stderr)
PY
docker compose exec -T n8n n8n import:credentials --input=/workflows/credentials.generated.json 2>&1 | grep -viE "^\s*$|deprecat|warn" | tail -2
rm -f n8n/credentials.generated.json

echo "→ workflows"
docker compose exec -T n8n n8n import:workflow --separate --input=/workflows/workflows 2>&1 | grep -viE "^\s*$|deprecat" | tail -3

echo "→ publishing (activating)"
for f in n8n/workflows/*.json; do
  id=$(python3 -c 'import json,sys; print(json.load(open(sys.argv[1]))["id"])' "$f")
  name=$(basename "$f" .json)
  if docker compose exec -T n8n n8n publish:workflow --id="$id" >/dev/null 2>&1; then echo "  ✓ $name"; else echo "  ✗ $name (publish failed: open it in n8n to see why)"; fi
done

echo "→ restarting n8n so production webhooks and schedules register"
docker compose up -d --force-recreate n8n >/dev/null 2>&1
for i in $(seq 1 60); do curl -sf "$N8N/healthz" >/dev/null && break; sleep 2; done
echo "✓ n8n ready at $N8N  (login: $OWNER_EMAIL)"
echo "  Agent webhook (internal): http://n8n:5678/webhook/maaldost-agent"
