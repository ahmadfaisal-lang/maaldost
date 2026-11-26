#!/usr/bin/env bash
# Creates the Chatwoot account + admin (no manual onboarding) and writes CHATWOOT_ACCOUNT_ID / CHATWOOT_API_TOKEN into .env.
# Usage: bash scripts/bootstrap-chatwoot.sh
set -euo pipefail
cd "$(dirname "$0")/.."
[ -f .env ] || { echo "Create .env first (cp .env.example .env)"; exit 1; }
get() { grep -E "^$1=" .env | head -1 | cut -d= -f2- | sed -e 's/[[:space:]]*#.*$//' -e 's/^"//' -e 's/"$//'; }
EMAIL=$(get CHATWOOT_ADMIN_EMAIL); PASS=$(get CHATWOOT_ADMIN_PASSWORD)
[ -n "$EMAIL" ] && [ -n "$PASS" ] || { echo "Set CHATWOOT_ADMIN_EMAIL and CHATWOOT_ADMIN_PASSWORD in .env"; exit 1; }

echo "→ bootstrapping Chatwoot account and admin ($EMAIL)…"
OUT=$(docker compose exec -T -e BOOT_ADMIN_EMAIL="$EMAIL" -e BOOT_ADMIN_PASSWORD="$PASS" chatwoot \
  bundle exec rails runner "$(cat scripts/bootstrap-chatwoot.rb)" 2>/dev/null | grep -E '^CHATWOOT_(ACCOUNT_ID|API_TOKEN)=')
[ -n "$OUT" ] || { echo "✗ bootstrap failed (is the chatwoot container healthy? docker compose ps)"; exit 1; }

set_env() {
  local k=$1 v=$2
  if grep -qE "^$k=" .env; then
    # keep any trailing comment off; replace the whole line
    sed -i.bak -E "s|^$k=.*|$k=$v|" .env && rm -f .env.bak
  else
    echo "$k=$v" >> .env
  fi
}
while IFS='=' read -r k v; do set_env "$k" "$v"; done <<< "$OUT"
echo "✓ wrote CHATWOOT_ACCOUNT_ID and CHATWOOT_API_TOKEN to .env"
echo "  Chatwoot login: $(get CHATWOOT_PUBLIC_URL)  ($EMAIL / password from .env)"
