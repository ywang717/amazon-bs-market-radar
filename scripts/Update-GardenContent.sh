#!/bin/sh
# Best-effort refresh of the 庭院与花园 categories after the main daily publish.
#
# Flow:
#   1. scrape only the garden sources (config/best-sellers-sources.garden.json)
#      into a scratch output root,
#   2. merge those categories into the canonical snapshot for the day,
#   3. re-register the capture receipt and publish to every target,
#   4. if any step fails because of a hosting quota (HTTP 503 / free-plan CPU
#      limit), remove this extra data and stop trying from then on.
#
# A disabled garden pass is recorded in .local/garden-update-disabled.json;
# delete that file to re-enable it.
set -eu

PROJECT_ROOT="$(CDPATH= cd -- "$(dirname -- "$0")/.." && pwd -P)"
DISABLE_FLAG="$PROJECT_ROOT/.local/garden-update-disabled.json"
GARDEN_CONFIG="$PROJECT_ROOT/config/best-sellers-sources.garden.json"
FULL_CONFIG="$PROJECT_ROOT/config/best-sellers-sources.json"
SCRATCH="$PROJECT_ROOT/.local/garden-capture"
SNAPSHOT_ROOT="$PROJECT_ROOT/var/amazon-bestsellers"

if [ -f "$DISABLE_FLAG" ]; then
  echo "garden updates are disabled: $(cat "$DISABLE_FLAG")"
  exit 0
fi
if [ ! -f "$GARDEN_CONFIG" ]; then
  echo "garden source config missing: $GARDEN_CONFIG" >&2
  exit 0
fi

export PATH="$PROJECT_ROOT/.local/node/bin:$PROJECT_ROOT/.local/powershell:$PROJECT_ROOT/web/node_modules/.bin:/opt/homebrew/bin:/usr/local/bin:$PATH"
PWSH="$PROJECT_ROOT/.local/powershell/pwsh"
if [ ! -x "$PWSH" ]; then PWSH="$(command -v pwsh)"; fi

LATEST_RECEIPT="$(find "$SNAPSHOT_ROOT" -mindepth 2 -maxdepth 2 -type f -name 'best-sellers-capture-receipt.json' -print 2>/dev/null | LC_ALL=C sort | tail -n 1)"
if [ -z "$LATEST_RECEIPT" ]; then
  echo "no completed capture found, skipping garden pass" >&2
  exit 0
fi
MARKET_DATE="$(basename "$(dirname "$LATEST_RECEIPT")")"
SNAPSHOT="$SNAPSHOT_ROOT/$MARKET_DATE/amazon-bestsellers.json"
RECEIPT="$SNAPSHOT_ROOT/$MARKET_DATE/best-sellers-capture-receipt.json"
BACKUP="$PROJECT_ROOT/.local/garden-capture/$MARKET_DATE/primary-snapshot.json"

echo "garden pass for $MARKET_DATE"
rm -rf "$SCRATCH"
mkdir -p "$SCRATCH/$MARKET_DATE"
cp "$SNAPSHOT" "$BACKUP"

LOG="$SCRATCH/collect.log"
if ! "$PWSH" -NoProfile -File "$PROJECT_ROOT/scripts/Collect-BestSellers.ps1" \
      -MarketDate "$MARKET_DATE" -OutputRoot "$SCRATCH" -ConfigPath "$GARDEN_CONFIG" > "$LOG" 2>&1; then
  echo "garden collection failed (scratch data kept at $SCRATCH)"
  tail -5 "$LOG" >&2 || true
  exit 0
fi

GARDEN_SNAPSHOT="$SCRATCH/$MARKET_DATE/amazon-bestsellers.json"
if [ ! -f "$GARDEN_SNAPSHOT" ]; then
  echo "garden collection produced no snapshot"
  exit 0
fi

python3 - "$SNAPSHOT" "$GARDEN_SNAPSHOT" <<'PY'
import json, sys
target_path, garden_path = sys.argv[1], sys.argv[2]
target = json.load(open(target_path, encoding="utf-8"))
garden = json.load(open(garden_path, encoding="utf-8"))
merged = 0
for key, value in garden.items():
    if isinstance(value, list) and key not in {"sources"}:
        target[key] = value
        merged += 1
with open(target_path, "w", encoding="utf-8") as handle:
    json.dump(target, handle, ensure_ascii=False, indent=2)
    handle.write("\n")
print(f"merged {merged} garden categories into {target_path}")
PY

# The receipt binds to the previous snapshot hash, so drop it before re-registering.
rm -f "$RECEIPT"
if ! "$PWSH" -NoProfile -File "$PROJECT_ROOT/scripts/Register-BestSellersSnapshot.ps1" \
      -SnapshotPath "$SNAPSHOT" -SourceConfigPath "$FULL_CONFIG" > "$SCRATCH/register.log" 2>&1; then
  echo "garden receipt registration failed; restoring the primary snapshot" >&2
  tail -5 "$SCRATCH/register.log" >&2 || true
  cp "$BACKUP" "$SNAPSHOT"
  rm -f "$RECEIPT"
  "$PWSH" -NoProfile -File "$PROJECT_ROOT/scripts/Register-BestSellersSnapshot.ps1" \
    -SnapshotPath "$SNAPSHOT" -SourceConfigPath "$FULL_CONFIG" > /dev/null 2>&1 || true
  exit 0
fi

PUBLISH_LOG="$SCRATCH/publish.log"
AMAZON_BS_SKIP_GARDEN=1 "$PROJECT_ROOT/scripts/Publish-MacosDashboard.sh" > "$PUBLISH_LOG" 2>&1 || true

if grep -Eqi "error code: 1102|503 Service Unavailable|\"503\"|resource limit|quota|worker exceeded" "$PUBLISH_LOG"; then
  echo "garden publish hit a hosting quota limit; disabling garden updates" >&2
  cp "$BACKUP" "$SNAPSHOT"
  rm -f "$RECEIPT"
  "$PWSH" -NoProfile -File "$PROJECT_ROOT/scripts/Register-BestSellersSnapshot.ps1" \
    -SnapshotPath "$SNAPSHOT" -SourceConfigPath "$FULL_CONFIG" > /dev/null 2>&1 || true
  {
    printf '{\n  "disabledAt": "%s",\n  "marketDate": "%s",\n  "reason": "hosting quota failure while publishing garden content",\n  "log": "%s"\n}\n' \
      "$(date -u +%Y-%m-%dT%H:%M:%SZ)" "$MARKET_DATE" "$PUBLISH_LOG"
  } > "$DISABLE_FLAG"
  echo "wrote $DISABLE_FLAG"
  exit 0
fi

echo "garden publish finished"
tail -3 "$PUBLISH_LOG" || true
