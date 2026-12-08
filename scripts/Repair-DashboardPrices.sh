#!/bin/sh
# Republish the days whose snapshot prices were repaired.
#
# For every day listed in .local/price-repair-days.txt (written by
# scripts/python/repair_prices.py --apply) this re-registers the capture
# receipt, rebuilds the dashboard sync bundle and POSTs it to every target in
# .local/dashboard-targets.txt.
set -eu

PROJECT_ROOT="$(CDPATH= cd -- "$(dirname -- "$0")/.." && pwd -P)"
DAYS_FILE="${1:-$PROJECT_ROOT/.local/price-repair-days.txt}"
TARGETS_FILE="${2:-$PROJECT_ROOT/.local/dashboard-targets.txt}"
SNAPSHOT_ROOT="$PROJECT_ROOT/var/amazon-bestsellers"

[[ -f "$DAYS_FILE" ]] || { echo "missing day list: $DAYS_FILE" >&2; exit 1; }
[[ -f "$TARGETS_FILE" ]] || { echo "missing target list: $TARGETS_FILE" >&2; exit 1; }

export PATH="$PROJECT_ROOT/.local/node/bin:$PROJECT_ROOT/.local/powershell:$PROJECT_ROOT/web/node_modules/.bin:/opt/homebrew/bin:/usr/local/bin:$PATH"
PWSH="$PROJECT_ROOT/.local/powershell/pwsh"
[[ -x "$PWSH" ]] || PWSH="$(command -v pwsh)"

fetch_proxies() {
  python3 -c 'import urllib.request; p=urllib.request.getproxies(); print(p.get("https") or p.get("http") or "")' 2>/dev/null || true
}
PROXY="${HTTPS_PROXY:-${https_proxy:-$(fetch_proxies)}}"

published=0
failed=0
while IFS= read -r day; do
  [[ -n "$day" ]] || continue
  snapshot="$SNAPSHOT_ROOT/$day/amazon-bestsellers.json"
  receipt="$SNAPSHOT_ROOT/$day/best-sellers-capture-receipt.json"
  [[ -f "$snapshot" ]] || { echo "skip $day (no snapshot)"; continue; }

  rm -f "$receipt"
  if ! "$PWSH" -NoProfile -File "$PROJECT_ROOT/scripts/Register-BestSellersSnapshot.ps1" \
        -SnapshotPath "$snapshot" -SourceConfigPath "$PROJECT_ROOT/config/best-sellers-sources.json" >/dev/null 2>&1; then
    echo "FAIL $day receipt"; failed=$((failed+1)); continue
  fi

  bundle_path="$PROJECT_ROOT/.local/price-repair-bundles/$day.json"
  mkdir -p "$(dirname "$bundle_path")"
  if ! "$PWSH" -NoProfile -File "$PROJECT_ROOT/scripts/New-DashboardSyncBundle.ps1" \
        -SnapshotPath "$snapshot" -OutputPath "$bundle_path" \
        -MetadataConflictPolicy quarantine >/dev/null 2>&1; then
    echo "FAIL $day bundle"; failed=$((failed+1)); continue
  fi

  day_ok=1
  while IFS= read -r line || [ -n "$line" ]; do
    case "$line" in ''|'#'*) continue ;; esac
    # shellcheck disable=SC2086
    set -- $line
    name="${1:-}"; url="${2:-}"; secret_file="${3:-}"; mode="${4:-}"
    [[ -n "$name" && -n "$url" && -n "$secret_file" ]] || continue
    case "$secret_file" in /*) ;; *) secret_file="$PROJECT_ROOT/$secret_file" ;; esac
    [[ -r "$secret_file" ]] || continue
    secret="$(cat "$secret_file")"
    base="${url%/}"
    code="$(curl -sS -m 180 ${PROXY:+-x "$PROXY"} -o /tmp/repair-post.json -w '%{http_code}' \
      -X POST "$base/api/sync/v1/bundles" \
      -H "Authorization: Bearer $secret" -H "Content-Type: application/json" \
      --data-binary "@$bundle_path" || echo 000)"
    if [ "$code" = "200" ] || [ "$code" = "201" ]; then
      echo "ok   $day -> $name $(head -c 90 /tmp/repair-post.json)"
    else
      echo "FAIL $day -> $name http=$code $(head -c 120 /tmp/repair-post.json)"
      [ "$mode" = "optional" ] || day_ok=0
    fi
  done < "$TARGETS_FILE"
  [ "$day_ok" -eq 1 ] && published=$((published+1)) || failed=$((failed+1))
done < "$DAYS_FILE"

echo "repaired days republished: $published failed: $failed"
[ "$failed" -eq 0 ]
