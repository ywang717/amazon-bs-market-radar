#!/usr/bin/env bash
# Push locally collected dashboard bundles to a self-hosted dashboard.
#
# Each day directory produced by the collection pipeline contains
# dashboard-sync-bundle.json; this posts them to POST /api/sync/v1/bundles with
# the host's SYNC_SECRET.
#
# Usage:
#   scripts/sync-bundles-to-host.sh https://amazon-bs-market-radar.<sub>.workers.dev
#   scripts/sync-bundles-to-host.sh <base-url> var/amazon-bestsellers-pacific-v2
#
# Environment:
#   SYNC_SECRET          secret value (otherwise read from .local/cloudflare-sync-secret)
#   SYNC_PROXY           optional HTTP proxy, e.g. http://127.0.0.1:15236
set -euo pipefail

ROOT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
BASE_URL="${1:?usage: sync-bundles-to-host.sh <base-url> [bundle-root]}"
BUNDLE_ROOT="${2:-$ROOT_DIR/var/amazon-bestsellers-pacific-v2}"

if [[ -z "${SYNC_SECRET:-}" ]]; then
  SECRET_FILE="$ROOT_DIR/.local/cloudflare-sync-secret"
  [[ -f "$SECRET_FILE" ]] || { echo "missing SYNC_SECRET and $SECRET_FILE" >&2; exit 1; }
  SYNC_SECRET="$(cat "$SECRET_FILE")"
fi

CURL_ARGS=(-sS -m 120 -X POST "$BASE_URL/api/sync/v1/bundles"
  -H "Authorization: Bearer $SYNC_SECRET" -H "Content-Type: application/json")
[[ -n "${SYNC_PROXY:-}" ]] && CURL_ARGS+=(-x "$SYNC_PROXY")

shopt -s nullglob
ok=0; dup=0; failed=0
for bundle in "$BUNDLE_ROOT"/*/dashboard-sync-bundle.json; do
  day="$(basename "$(dirname "$bundle")")"
  body="$(mktemp)"
  code="$(curl "${CURL_ARGS[@]}" --data-binary "@$bundle" -o "$body" -w '%{http_code}')"
  case "$code" in
    200|201) ok=$((ok+1)); echo "ok   $day $(head -c 120 "$body")" ;;
    409) dup=$((dup+1)); echo "dup  $day" ;;
    *) failed=$((failed+1)); echo "FAIL $day http=$code $(head -c 200 "$body")" >&2 ;;
  esac
  rm -f "$body"
done
echo "imported=$ok duplicate=$dup failed=$failed"
[[ "$failed" -eq 0 ]]
