#!/bin/bash
# Daily guard: verify the public dashboard is serving the newest captured market
# day, and repair the pipeline when it is not.
#
# Checks (cheap, read-only):
#   1. the Worker's D1 latest_data_date via /api/health
#   2. the client payload (/data/snapshots.json) the pages actually render from
#   3. the newest local capture with a verified receipt
#
# Repair ladder:
#   * client payload stale          -> Refresh-ClientData.sh (re-export + deploy assets)
#   * D1 stale vs local capture     -> Publish-MacosDashboard.sh (re-publish that day)
#   * local capture missing         -> Start-Amazon-BS-macos.sh -Mode DailyAuto, then publish
set -uo pipefail

ROOT="$(cd "$(dirname "$0")/.." && pwd -P)"
# launchd starts with a minimal PATH; the deploy/export steps need node + npx.
export PATH="$ROOT/.local/node/bin:$ROOT/.local/powershell:/opt/homebrew/bin:/usr/local/bin:/usr/bin:/bin:$PATH"
SITE="${DASHBOARD_URL:-https://amazon-bs-market-radar.warrenwyh.workers.dev}"
PROXY="${DASHBOARD_PROXY:-http://127.0.0.1:15236}"
LOG_DIR="$ROOT/var/scheduler"
LOG="$LOG_DIR/monitor.log"
mkdir -p "$LOG_DIR"

log() { printf '%s %s\n' "$(date '+%Y-%m-%dT%H:%M:%S%z')" "$*" | tee -a "$LOG"; }

# Make the local state publishable again: a re-collection can leave the capture
# receipt bound to an older snapshot and the local import out of date.
normalize_capture() {
  local date="$1" snap="$ROOT/var/amazon-bestsellers/$1/amazon-bestsellers.json"
  local receipt="$ROOT/var/amazon-bestsellers/$1/best-sellers-capture-receipt.json"
  [ -f "$snap" ] || return 0
  if ! python3 - "$snap" "$receipt" <<'PYCHK'
import hashlib, json, sys
try:
    receipt = json.load(open(sys.argv[2], encoding="utf-8"))
    current = hashlib.sha256(open(sys.argv[1], "rb").read()).hexdigest()
    raise SystemExit(0 if receipt.get("snapshot_sha256") == current else 3)
except FileNotFoundError:
    raise SystemExit(3)
PYCHK
  then
    log "receipt does not match the current snapshot -> re-registering $date"
    cp "$receipt" "$receipt.bak" 2>/dev/null || true
    rm -f "$receipt"
    "$ROOT/.local/powershell/pwsh" -NoProfile -File "$ROOT/scripts/Register-BestSellersSnapshot.ps1" -SnapshotPath "$snap" -SourceConfigPath "$ROOT/config/best-sellers-sources.json" >/dev/null 2>&1 || log "WARN receipt re-registration failed"
  fi
  "$ROOT/.local/powershell/pwsh" -NoProfile -File "$ROOT/scripts/Import-VerifiedBestSellersSnapshot.ps1" -SnapshotPath "$snap" -ReceiptPath "$receipt" >/dev/null 2>&1 || log "WARN snapshot import failed"
}

curl_site() {
  if [ -n "$PROXY" ]; then curl -sS -m 90 -x "$PROXY" "$@"; else curl -sS -m 90 "$@"; fi
}

LOCAL_DATE="$(find "$ROOT/var/amazon-bestsellers" -mindepth 2 -maxdepth 2 -type f -name 'best-sellers-capture-receipt.json' -print 2>/dev/null | LC_ALL=C sort | tail -n 1 | xargs -I{} dirname {} | xargs -I{} basename {})"
if [ -z "$LOCAL_DATE" ]; then
  log "ERROR no local capture receipt found"
  exit 1
fi

HEALTH_DATE="$(curl_site "$SITE/api/health" | python3 -c 'import json,sys
try:
    print(json.load(sys.stdin).get("latest_data_date") or "")
except Exception:
    print("")')"
CLIENT_DATE="$(curl_site "$SITE/data/snapshots.json" | python3 -c 'import json,sys
try:
    rows=json.load(sys.stdin)
    print(max((r.get("market_date","") for r in rows), default=""))
except Exception:
    print("")')"

log "check local=$LOCAL_DATE d1=${HEALTH_DATE:-?} client=${CLIENT_DATE:-?}"

repair=0
if [ "$HEALTH_DATE" != "$LOCAL_DATE" ]; then
  log "D1 is stale (d1=${HEALTH_DATE:-none} local=$LOCAL_DATE) -> republishing"
  normalize_capture "$LOCAL_DATE"
  AMAZON_BS_SKIP_CLIENT_DATA=1 "$ROOT/scripts/Publish-MacosDashboard.sh" >>"$LOG" 2>&1 || log "WARN publish failed"
  repair=1
fi
if [ "$CLIENT_DATE" != "$LOCAL_DATE" ]; then
  log "client payload stale (client=${CLIENT_DATE:-none} local=$LOCAL_DATE) -> refreshing assets"
  "$ROOT/scripts/Refresh-ClientData.sh" >>"$LOG" 2>&1 || log "WARN client data refresh failed"
  repair=1
fi

if [ "$repair" -eq 0 ]; then
  log "OK dashboard serves $LOCAL_DATE"
  exit 0
fi

# Re-check after repair; if still stale, fall back to a full daily run.
HEALTH_DATE="$(curl_site "$SITE/api/health" | python3 -c 'import json,sys
try:
    print(json.load(sys.stdin).get("latest_data_date") or "")
except Exception:
    print("")')"
CLIENT_DATE="$(curl_site "$SITE/data/snapshots.json" | python3 -c 'import json,sys
try:
    rows=json.load(sys.stdin)
    print(max((r.get("market_date","") for r in rows), default=""))
except Exception:
    print("")')"
if [ "$HEALTH_DATE" = "$LOCAL_DATE" ] && [ "$CLIENT_DATE" = "$LOCAL_DATE" ]; then
  log "REPAIRED dashboard now serves $LOCAL_DATE"
  exit 0
fi

log "still stale after repair (d1=${HEALTH_DATE:-none} client=${CLIENT_DATE:-none}) -> running full daily pipeline"
"$ROOT/Start-Amazon-BS-macos.sh" -Mode DailyAuto -SkipEmail >>"$LOG" 2>&1 || log "WARN daily pipeline failed"
"$ROOT/scripts/Publish-MacosDashboard.sh" >>"$LOG" 2>&1 || log "WARN publish failed"

HEALTH_DATE="$(curl_site "$SITE/api/health" | python3 -c 'import json,sys
try:
    print(json.load(sys.stdin).get("latest_data_date") or "")
except Exception:
    print("")')"
if [ "$HEALTH_DATE" = "$LOCAL_DATE" ]; then
  log "REPAIRED via full pipeline, dashboard serves $LOCAL_DATE"
  exit 0
fi
log "FAILED dashboard still at ${HEALTH_DATE:-none}"
exit 1
