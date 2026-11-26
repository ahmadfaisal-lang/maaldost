#!/usr/bin/env bash
# Replays a recorded Chatwoot agent-bot payload against the n8n agent webhook (payloads are marked dry_run).
#   bash scripts/replay-payload.sh evals/payloads/text.json
set -euo pipefail
cd "$(dirname "$0")/.."
PORT=$(grep -E '^N8N_PORT=' .env | cut -d= -f2 | sed 's/ *#.*//'); PORT=${PORT:-5678}
# unique message id so the dedupe step does not skip it
python3 -c 'import json,sys,time; d=json.load(open(sys.argv[1])); d["id"]=f"{d["id"]}-{int(time.time())}"; print(json.dumps(d))' "${1:-evals/payloads/text.json}" |
  curl -s -X POST "http://localhost:${PORT}/webhook/maaldost-agent" -H 'content-type: application/json' --data @- ; echo
