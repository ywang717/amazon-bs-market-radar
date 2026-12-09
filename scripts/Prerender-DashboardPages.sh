#!/bin/bash
# Pre-render the dashboard (documents + RSC payloads) and publish them to KV.
#
# The Worker answers page views and client-side navigations from the PREGEN KV
# namespace, which keeps the site inside the Workers free plan's 10ms CPU budget.
#
# IMPORTANT: run this after the final `deploy-cloudflare.sh` build, without
# rebuilding in between - the HTML references hashed client chunks from
# web/dist, and a rebuild would change those hashes.
#
# Usage: scripts/Prerender-DashboardPages.sh [--skip-data]
set -euo pipefail

ROOT="$(cd "$(dirname "$0")/.." && pwd -P)"
WEB="$ROOT/web"
CFG="dist/server/wrangler.json"
TMP="$ROOT/.local/prerender"
STATE="$TMP/state"
PAGES="$TMP/pages"

SKIP_DATA=0
[[ "${1:-}" == "--skip-data" ]] && SKIP_DATA=1

[[ -f "$ROOT/.local/cloudflare-deploy.env" ]] || { echo "missing .local/cloudflare-deploy.env" >&2; exit 1; }
# shellcheck disable=SC1091
. "$ROOT/.local/cloudflare-deploy.env"
: "${CF_KV_ID:?CF_KV_ID is required}"

mkdir -p "$PAGES"

if [[ "$SKIP_DATA" -eq 0 ]]; then
  echo "==> exporting remote D1 data"
  ( cd "$WEB" && npx wrangler d1 export DB --remote --config "$CFG" --output "$TMP/data.sql" >/dev/null )
  echo "==> loading it into a throwaway local D1"
  rm -rf "$STATE"; mkdir -p "$STATE"
  ( cd "$WEB" && npx wrangler d1 execute DB --local --config "$CFG" --persist-to "$STATE" --file "$TMP/data.sql" >/dev/null )
fi

echo "==> rendering documents and RSC payloads"
python3 "$ROOT/scripts/prerender_capture.py" --state "$STATE" --pages "$PAGES"

echo "==> uploading to KV namespace $CF_KV_ID"
python3 "$ROOT/scripts/upload_pregen.py" --pages "$PAGES"
