#!/bin/bash
# Refresh the static JSON payloads the client-rendered pages consume, then
# redeploy the Worker assets. Run after the daily publish so the dashboards show
# the newest market day.
#
# Order matters: build (when code changed) -> this script -> assets deploy.
set -euo pipefail
ROOT="$(cd "$(dirname "$0")/.." && pwd -P)"
WEB="$ROOT/web"
CFG="dist/server/wrangler.json"
STATE="$ROOT/.local/client-data-state"

echo "==> exporting production D1"
rm -rf "$STATE"; mkdir -p "$STATE"
( cd "$WEB" && npx wrangler d1 export DB --remote --config "$CFG" --output "$ROOT/.local/client-data.sql" >/dev/null )
( cd "$WEB" && npx wrangler d1 execute DB --local --config "$CFG" --persist-to "$STATE" --file "$ROOT/.local/client-data.sql" >/dev/null )

echo "==> writing /data payloads"
pkill -f "wrangler dev" 2>/dev/null || true
python3 "$ROOT/scripts/export_client_data.py" --state "$STATE"

echo "==> deploying assets"
"$ROOT/scripts/deploy-cloudflare.sh" --deploy-only
