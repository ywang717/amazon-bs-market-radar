#!/bin/bash
# Pre-render the dashboard pages locally and publish them to the PREGEN KV
# namespace. The Worker then answers page views with a single KV read, which
# keeps the site inside the Workers free plan's 10ms CPU budget.
#
# Usage: scripts/Prerender-DashboardPages.sh [--skip-data]
set -euo pipefail

ROOT="$(cd "$(dirname "$0")/.." && pwd -P)"
WEB="$ROOT/web"
CFG="dist/server/wrangler.json"
TMP="$ROOT/.local/prerender"
STATE="$TMP/state"
PORT="${PRERENDER_PORT:-8787}"
BASE="http://127.0.0.1:$PORT"

SKIP_DATA=0
[[ "${1:-}" == "--skip-data" ]] && SKIP_DATA=1

[[ -f "$ROOT/.local/cloudflare-deploy.env" ]] || { echo "missing .local/cloudflare-deploy.env" >&2; exit 1; }
# shellcheck disable=SC1091
. "$ROOT/.local/cloudflare-deploy.env"
: "${CF_KV_ID:?CF_KV_ID is required}"

mkdir -p "$TMP/pages"

if [[ "$SKIP_DATA" -eq 0 ]]; then
  echo "==> exporting remote D1 data"
  ( cd "$WEB" && npx wrangler d1 export DB --remote --config "$CFG" --output "$TMP/data.sql" >/dev/null )
  echo "==> loading it into a throwaway local D1"
  rm -rf "$STATE"; mkdir -p "$STATE"
  ( cd "$WEB" && npx wrangler d1 execute DB --local --config "$CFG" --persist-to "$STATE" --file "$TMP/data.sql" >/dev/null )
fi

echo "==> starting local worker on $BASE"
( cd "$WEB" && npx wrangler dev --config "$CFG" --local --persist-to "$STATE" --ip 127.0.0.1 --port "$PORT" > "$TMP/dev.log" 2>&1 ) &
DEV_PID=$!
trap 'kill "$DEV_PID" 2>/dev/null || true' EXIT

for _ in $(seq 1 90); do
  if curl -fsS -m 2 "$BASE/api/health" >/dev/null 2>&1; then break; fi
  sleep 1
done
curl -fsS -m 5 "$BASE/api/health" >/dev/null || { echo "local worker did not start" >&2; tail -20 "$TMP/dev.log" >&2; exit 1; }

echo "==> rendering pages"
python3 - "$BASE" "$TMP/pages" <<'PY'
import itertools, json, sys, urllib.parse, urllib.request

base, out_dir = sys.argv[1], sys.argv[2]
routes = ["/", "/market", "/products", "/brands", "/rankings", "/reports", "/analysis", "/insights"]
categories = ["pressure_washers", "sump_pumps", "pressure_washer_accessories", "garden_hoses"]
segments = ["machines", "all"]

targets: list[str] = list(routes)
for route, category, segment in itertools.product(routes, categories, segments):
    query = urllib.parse.urlencode({"category": category, "segment": segment})
    targets.append(f"{route}?{query}")

manifest = []
for target in targets:
    url = base + target
    try:
        with urllib.request.urlopen(url, timeout=120) as response:
            html = response.read().decode("utf-8", "replace")
            status = response.status
    except Exception as exc:  # noqa: BLE001
        print(f"FAIL {target}: {exc}", flush=True)
        continue
    if status != 200 or "error code" in html[:400]:
        print(f"SKIP {target}: status={status}", flush=True)
        continue
    name = (target.replace("/", "_").replace("?", "_").replace("&", "_").replace("=", "-") or "root").strip("_")
    path = f"{out_dir}/{name or 'root'}.html"
    with open(path, "w", encoding="utf-8") as handle:
        handle.write(html)
    manifest.append({"key": "page:" + target, "file": path})
    print(f"ok {target} ({len(html)} bytes)", flush=True)

with open(f"{out_dir}/manifest.json", "w", encoding="utf-8") as handle:
    json.dump(manifest, handle)
print(f"rendered {len(manifest)} pages")
PY

echo "==> uploading pages to KV namespace $CF_KV_ID"
UPLOADED=0
while IFS=$'\t' read -r key file; do
  [[ -n "$key" ]] || continue
  ( cd "$WEB" && npx wrangler kv key put --namespace-id "$CF_KV_ID" --path "$file" "$key" --remote >/dev/null )
  UPLOADED=$((UPLOADED + 1))
done < <(python3 -c "
import json,sys
for item in json.load(open('$TMP/pages/manifest.json')):
    print(item['key'] + '\t' + item['file'])
")

echo "prerendered pages published: $UPLOADED"
