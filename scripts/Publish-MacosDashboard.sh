#!/bin/sh
# Publish the newest local capture to every configured dashboard target.
#
# Targets live in .local/dashboard-targets.txt (gitignored), one per line:
#
#   <name> <url> <secret-file> [optional]
#
# `optional` targets are attempted but do not fail the job when they error
# (useful for the ChatGPT Site once its plan lapses). When the file is missing
# the historical single target (chatgpt.site) is used, so older checkouts keep
# working.
set -eu

# Resolve symlinks: receipts store physical paths, and Resolve-Path on macOS
# does not normalise the Documents -> Projects alias.
PROJECT_ROOT="$(CDPATH= cd -- "$(dirname -- "$0")/.." && pwd -P)"
TARGETS_FILE="$PROJECT_ROOT/.local/dashboard-targets.txt"

# launchd does not inherit terminal proxy variables. Reuse the user's macOS
# system proxy when no explicit process proxy was configured.
PROXY_PYTHON="$(command -v python3 || true)"
if [ -n "$PROXY_PYTHON" ]; then
  if [ -z "${HTTPS_PROXY:-${https_proxy:-}}" ]; then
    SYSTEM_HTTPS_PROXY="$("$PROXY_PYTHON" -c 'import urllib.request; print(urllib.request.getproxies().get("https", ""))' 2>/dev/null || true)"
    if [ -n "$SYSTEM_HTTPS_PROXY" ]; then export HTTPS_PROXY="$SYSTEM_HTTPS_PROXY"; fi
  fi
  if [ -z "${HTTP_PROXY:-${http_proxy:-}}" ]; then
    SYSTEM_HTTP_PROXY="$("$PROXY_PYTHON" -c 'import urllib.request; print(urllib.request.getproxies().get("http", ""))' 2>/dev/null || true)"
    if [ -n "$SYSTEM_HTTP_PROXY" ]; then export HTTP_PROXY="$SYSTEM_HTTP_PROXY"; fi
  fi
fi

export PATH="$PROJECT_ROOT/.local/node/bin:$PROJECT_ROOT/.local/powershell:$PROJECT_ROOT/web/node_modules/.bin:/opt/homebrew/bin:/usr/local/bin:$PATH"
PWSH="$PROJECT_ROOT/.local/powershell/pwsh"
if [ ! -x "$PWSH" ]; then PWSH="$(command -v pwsh)"; fi

LATEST_RECEIPT="$(find "$PROJECT_ROOT/var/amazon-bestsellers" -mindepth 2 -maxdepth 2 -type f -name 'best-sellers-capture-receipt.json' -print 2>/dev/null | LC_ALL=C sort | tail -n 1)"
if [ -z "$LATEST_RECEIPT" ]; then
  echo "No completed market snapshot receipt found under $PROJECT_ROOT/var/amazon-bestsellers" >&2
  exit 1
fi
MARKET_DATE="$(basename "$(dirname "$LATEST_RECEIPT")")"

DEFAULT_URL="https://amazon-bs-market-radar-pacific.warrenwangyihao.chatgpt.site/"
DEFAULT_SECRET_FILE="$PROJECT_ROOT/.local/dashboard-sync-secret"

publish_one() {
  name="$1"; url="$2"; secret_file="$3"
  if [ ! -r "$secret_file" ]; then
    echo "[$name] dashboard sync secret is missing: $secret_file" >&2
    return 1
  fi
  AMAZON_BS_DASHBOARD_SYNC_SECRET="$(cat "$secret_file")"
  export AMAZON_BS_DASHBOARD_SYNC_SECRET
  echo "[$name] publishing $MARKET_DATE to $url"
  "$PWSH" -NoProfile -File "$PROJECT_ROOT/scripts/Publish-BestSellersDashboard.ps1" \
    -DashboardUrl "$url" -MarketDate "$MARKET_DATE"
}

failures=0
targets_seen=0
if [ -r "$TARGETS_FILE" ]; then
  while IFS= read -r line || [ -n "$line" ]; do
    case "$line" in ''|'#'*) continue ;; esac
    # shellcheck disable=SC2086
    set -- $line
    name="${1:-}"; url="${2:-}"; secret="${3:-}"; mode="${4:-}"
    [ -n "$name" ] && [ -n "$url" ] && [ -n "$secret" ] || continue
    case "$secret" in /*) ;; *) secret="$PROJECT_ROOT/$secret" ;; esac
    targets_seen=$((targets_seen + 1))
    if publish_one "$name" "$url" "$secret"; then
      echo "[$name] ok"
    elif [ "$mode" = "optional" ]; then
      echo "[$name] failed (optional target, continuing)" >&2
    else
      echo "[$name] FAILED" >&2
      failures=$((failures + 1))
    fi
  done < "$TARGETS_FILE"
fi

if [ "$targets_seen" -eq 0 ]; then
  publish_one "chatgpt-site" "$DEFAULT_URL" "$DEFAULT_SECRET_FILE" || failures=$((failures + 1))
fi

if [ "$failures" -gt 0 ]; then
  echo "publish finished with $failures failing target(s)" >&2
  exit 1
fi
# Refresh the pre-rendered HTML so the Worker keeps answering page views from KV
# (a full server render exceeds the Workers free plan's CPU budget).
if [ "${AMAZON_BS_SKIP_PRERENDER:-0}" != "1" ]; then
  "$PROJECT_ROOT/scripts/Prerender-DashboardPages.sh" || echo "prerender failed (ignored)" >&2
fi

echo "publish finished"

# After a successful publish, refresh the 庭院与花园 categories as a best-effort
# extra pass. It disables itself when publishing that content hits a quota limit.
# The scheduled capture already covers every configured source (which includes
# the 庭院与花园 categories), so the separate garden pass is opt-in only:
#   AMAZON_BS_GARDEN_PASS=1 scripts/Publish-MacosDashboard.sh
if [ "${AMAZON_BS_GARDEN_PASS:-0}" = "1" ]; then
  "$PROJECT_ROOT/scripts/Update-GardenContent.sh" || echo "garden pass failed (ignored)" >&2
fi
