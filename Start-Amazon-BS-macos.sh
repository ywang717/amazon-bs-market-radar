#!/bin/sh
set -eu

# Resolve symlinks: receipts and the orchestrator compare physical paths.
PROJECT_ROOT="$(CDPATH= cd -- "$(dirname -- "$0")" && pwd -P)"
# The capture receipt and sync bundle are validated against the canonical
# category registry, so the scheduled run collects every configured source.
# The self-hosted worker still trims to four categories via its sync allowlist.
export AMAZON_BS_SOURCES_CONFIG="${AMAZON_BS_SOURCES_CONFIG:-$PROJECT_ROOT/config/best-sellers-sources.json}"
export PATH="$PROJECT_ROOT/.local/node/bin:$PROJECT_ROOT/.local/powershell:$PROJECT_ROOT/web/node_modules/.bin:/opt/homebrew/bin:/usr/local/bin:$PATH"
export WRANGLER_WRITE_LOGS="${WRANGLER_WRITE_LOGS:-false}"
export WRANGLER_LOG_PATH="${WRANGLER_LOG_PATH:-$PROJECT_ROOT/.wrangler/logs}"
export MINIFLARE_REGISTRY_PATH="${MINIFLARE_REGISTRY_PATH:-$PROJECT_ROOT/.wrangler/registry}"

PWSH="$PROJECT_ROOT/.local/powershell/pwsh"
if [ ! -x "$PWSH" ]; then
  PWSH="$(command -v pwsh || true)"
fi
if [ -z "$PWSH" ]; then
  echo "PowerShell is not installed. Run: ./scripts/install-macos-runtime.sh" >&2
  exit 1
fi

if [ "$#" -eq 0 ]; then
  exec "$PWSH" -NoProfile -File "$PROJECT_ROOT/scripts/Start-LocalPackage.ps1" -Mode Test
fi

exec "$PWSH" -NoProfile -File "$PROJECT_ROOT/scripts/Start-LocalPackage.ps1" "$@"
