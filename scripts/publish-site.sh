#!/usr/bin/env bash
# Publish the current web/ build to the live ChatGPT Site without the Codex app.
#
# The Codex desktop/web agent is not required: every publish step below is a
# direct call to the official Sites connector MCP gateway that the app itself
# uses (POST /backend-api/codex/apps, JSON-RPC "tools/call"):
#
#   sites_create_source_repository_write_credential -> git push of the source
#   sites_save_site_version                         -> build a saved version
#   sites_deploy_site_version                       -> publish to live
#   sites_get_deployment_status                     -> poll until done
#
# Auth uses the ChatGPT login already stored by Codex (~/.codex/auth.json).
# The token is only ever held in process environment; it is never written to
# this repository, to git config, or to the build output.
#
# Usage:
#   scripts/publish-site.sh --confirm           # build, save, deploy, verify
#   scripts/publish-site.sh --confirm --skip-build
#   scripts/publish-site.sh --check             # read-only: site + version list
#
# Optional environment:
#   SITES_PROXY   HTTP proxy used for every request (default http://127.0.0.1:15236)
#   SITES_TOKEN   override the access token instead of reading ~/.codex/auth.json
#
# Rollback: re-deploy a previous version, e.g.
#   sites_deploy_site_version {"project_id":"...","version_id":"...~appgver_..."}
set -euo pipefail

ROOT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
WEB_DIR="$ROOT_DIR/web"
PROXY="${SITES_PROXY:-http://127.0.0.1:15236}"
BASE="https://chatgpt.com"
MCP="$BASE/backend-api/codex/apps"
AUTH_FILE="${HOME}/.codex/auth.json"
WORK_DIR="$(mktemp -d)"
ARCHIVE="$WORK_DIR/site-dist.tar"

MODE="deploy"
SKIP_BUILD=0
for arg in "$@"; do
  case "$arg" in
    --confirm) MODE="deploy" ;;
    --check) MODE="check" ;;
    --skip-build) SKIP_BUILD=1 ;;
    -h|--help) sed -n '2,30p' "${BASH_SOURCE[0]}"; exit 0 ;;
    *) echo "unknown argument: $arg" >&2; exit 2 ;;
  esac
done

cleanup() { rm -rf "$WORK_DIR"; }
trap cleanup EXIT

need() { command -v "$1" >/dev/null 2>&1 || { echo "missing dependency: $1" >&2; exit 1; }; }
need curl
need git
need node
need tar

json() { node -e "let s='';process.stdin.on('data',d=>s+=d).on('end',()=>{const o=JSON.parse(s);console.log($1)})"; }

read_token() {
  if [[ -n "${SITES_TOKEN:-}" ]]; then echo "$SITES_TOKEN"; return; fi
  [[ -f "$AUTH_FILE" ]] || { echo "no ChatGPT login found at $AUTH_FILE" >&2; exit 1; }
  node -e "const d=require('$AUTH_FILE');process.stdout.write(d.tokens.access_token)"
}

read_account() {
  node -e "const d=require('$AUTH_FILE');process.stdout.write(d.tokens.account_id||'')"
}

PROJECT_ID="$(node -e "process.stdout.write(require('$WEB_DIR/.openai/hosting.json').project_id)")"
TOKEN="$(read_token)"
ACCOUNT="$(read_account)"
[[ -n "$TOKEN" ]] || { echo "empty access token" >&2; exit 1; }

# Official MCP gateway call: one JSON-RPC round trip per tool invocation.
mcp_call() {
  local tool="$1" args="$2" body resp
  body="$WORK_DIR/rpc.json"
  node -e '
    const [tool, raw] = process.argv.slice(1);
    process.stdout.write(JSON.stringify({
      jsonrpc: "2.0", id: 1, method: "tools/call",
      params: { name: tool, arguments: JSON.parse(raw) },
    }));
  ' "$tool" "$args" > "$body"
  resp="$WORK_DIR/rpc-resp.json"
  curl -sS -m 300 -x "$PROXY" -X POST "$MCP" \
    -H "Authorization: Bearer $TOKEN" \
    -H "ChatGPT-Account-ID: $ACCOUNT" \
    -H "Content-Type: application/json" \
    -H "Accept: application/json, text/event-stream" \
    --data-binary "@$body" -o "$resp"
  node -e '
    const fs = require("fs");
    const d = JSON.parse(fs.readFileSync(process.argv[1], "utf8"));
    if (d.error) { console.error("MCP error: " + JSON.stringify(d.error)); process.exit(1); }
    const r = d.result || {};
    const payload = r.structuredContent ?? JSON.parse((r.content?.[0]?.text) || "{}");
    if (r.isError) { console.error("tool error: " + JSON.stringify(payload)); process.exit(1); }
    process.stdout.write(JSON.stringify(payload));
  ' "$resp"
}

sites_fetch() {
  curl -sS -m 120 -x "$PROXY" \
    -H "Authorization: Bearer $TOKEN" \
    -H "ChatGPT-Account-ID: $ACCOUNT" \
    "$BASE$1"
}

echo "project : $PROJECT_ID"
echo "proxy   : $PROXY"

SITE="$(mcp_call sites_get_site "{\"project_id\":\"$PROJECT_ID\"}")"
echo "site    : $(echo "$SITE" | json 'o.title + " (access_mode=" + o.access_mode + ", latest_version=" + o.latest_version_number + ")"')"

if [[ "$MODE" == "check" ]]; then
  mcp_call sites_list_site_versions "{\"project_id\":\"$PROJECT_ID\",\"limit\":5}" \
    | json 'o.items.map(v => v.version_number + " " + v.id + " " + (v.deployments||[]).map(d=>d.status).join(",")).join("\n")'
  exit 0
fi

# 1. Build the deployable output from the current web/ tree.
if [[ "$SKIP_BUILD" -eq 0 ]]; then
  echo "==> building web/"
  ( cd "$WEB_DIR" && npm run build )
fi
[[ -f "$WEB_DIR/dist/server/index.js" ]] || { echo "build output missing: dist/server/index.js" >&2; exit 1; }

# The Sites platform expects the archive to be rooted at the project root and to
# contain dist/server/index.js, so tar the dist directory itself, not its contents.
tar -cf "$ARCHIVE" -C "$WEB_DIR" dist
echo "==> archive $(du -h "$ARCHIVE" | cut -f1)"

# 2. Push the source snapshot to the Site's git repository.
CRED="$(mcp_call sites_create_source_repository_write_credential "{\"project_id\":\"$PROJECT_ID\"}")"
REMOTE_URL="$(echo "$CRED" | json 'o.remote_url')"
GIT_TOKEN="$(echo "$CRED" | json 'o.token')"
BRANCH="$(echo "$CRED" | json 'o.branch')"

REPO_DIR="$WORK_DIR/site-repo"
git init -q -b "$BRANCH" "$REPO_DIR"
git -C "$REPO_DIR" config http.proxy "$PROXY"
git -C "$REPO_DIR" config http.extraHeader "Authorization: Bearer $GIT_TOKEN"
git -C "$REPO_DIR" remote add origin "$REMOTE_URL"
echo "==> fetching $BRANCH"
GIT_TERMINAL_PROMPT=0 git -C "$REPO_DIR" fetch -q origin "$BRANCH"

# Replace the tracked tree with the current source, keeping the repository's
# own .gitignore so node_modules/dist stay out of the snapshot.
git -C "$REPO_DIR" checkout -q "$BRANCH" -- . || true
git -C "$REPO_DIR" checkout -q -B "$BRANCH" FETCH_HEAD
find "$REPO_DIR" -mindepth 1 -maxdepth 1 ! -name .git ! -name .gitignore -exec rm -rf {} +
( cd "$ROOT_DIR" && git archive HEAD:web ) | tar -x -C "$REPO_DIR"

git -C "$REPO_DIR" add -A
if git -C "$REPO_DIR" diff --cached --quiet; then
  echo "==> source tree already matches the remote branch, reusing FETCH_HEAD"
  COMMIT_SHA="$(git -C "$REPO_DIR" rev-parse FETCH_HEAD)"
else
  git -C "$REPO_DIR" -c user.name="${GIT_AUTHOR_NAME:-Sites Publisher}" \
    -c user.email="${GIT_AUTHOR_EMAIL:-sites-publisher@localhost}" \
    commit -q -m "${SITE_COMMIT_MESSAGE:-chore: publish site source}"
  COMMIT_SHA="$(git -C "$REPO_DIR" rev-parse HEAD)"
  echo "==> pushing $COMMIT_SHA"
  GIT_TERMINAL_PROMPT=0 git -C "$REPO_DIR" push -q origin "$BRANCH"
fi

# 3. Upload the archive and save it as a new version.
echo "==> uploading archive"
SIZE="$(stat -f%z "$ARCHIVE")"
ENTRY="$(node -e '
  const [name, size] = process.argv.slice(1);
  process.stdout.write(JSON.stringify({
    file_name: name, file_size: Number(size), use_case: "codex",
    timezone_offset_min: -480, reset_rate_limits: false,
  }));
' "site-dist.tar" "$SIZE" | curl -sS -m 120 -x "$PROXY" -X POST "$BASE/backend-api/files" \
  -H "Authorization: Bearer $TOKEN" -H "ChatGPT-Account-ID: $ACCOUNT" \
  -H "Content-Type: application/json" --data-binary @-)"
FILE_ID="$(echo "$ENTRY" | json 'o.file_id')"
UPLOAD_URL="$(echo "$ENTRY" | json 'o.upload_url')"

curl -sS -m 600 -X PUT -H "x-ms-blob-type: BlockBlob" -H "x-ms-version: 2020-04-08" \
  -H "Content-Type: application/octet-stream" --data-binary "@$ARCHIVE" -o /dev/null "$UPLOAD_URL"

MARK="$(curl -sS -m 120 -x "$PROXY" -X POST "$BASE/backend-api/files/$FILE_ID/uploaded" \
  -H "Authorization: Bearer $TOKEN" -H "ChatGPT-Account-ID: $ACCOUNT" \
  -H "Content-Type: application/json" -d '{}')"
DOWNLOAD_URL="$(echo "$MARK" | json 'o.download_url')"

echo "==> saving version"
VERSION="$(mcp_call sites_save_site_version "$(node -e '
  const [pid, sha, fid, url] = process.argv.slice(1);
  process.stdout.write(JSON.stringify({
    project_id: pid, commit_sha: sha,
    archive: { file_id: fid, download_url: url, mime_type: "application/x-tar", file_name: "site-dist.tar" },
  }));
' "$PROJECT_ID" "$COMMIT_SHA" "$FILE_ID" "$DOWNLOAD_URL")")"
VERSION_ID="$(echo "$VERSION" | json 'o.id')"
echo "    version $(echo "$VERSION" | json 'o.version_number') -> $VERSION_ID"

# 4. Deploy to the site's current audience (never changes access settings).
echo "==> deploying"
DEPLOY="$(mcp_call sites_deploy_site_version "{\"project_id\":\"$PROJECT_ID\",\"version_id\":\"$VERSION_ID\"}")"
DEPLOYMENT_ID="$(echo "$DEPLOY" | json 'o.id')"
LIVE_URL="$(echo "$DEPLOY" | json 'o.url')"

for _ in $(seq 1 40); do
  STATUS="$(mcp_call sites_get_deployment_status \
    "{\"project_id\":\"$PROJECT_ID\",\"deployment_id\":\"$DEPLOYMENT_ID\"}")"
  STATE="$(echo "$STATUS" | json 'o.status')"
  echo "    $STATE"
  [[ "$STATE" == "succeeded" ]] && break
  [[ "$STATE" == "failed" ]] && { echo "deployment failed: $(echo "$STATUS" | json 'o.failure_message')" >&2; exit 1; }
  sleep 5
done
[[ "${STATE:-}" == "succeeded" ]] || { echo "deployment did not finish" >&2; exit 1; }

# 5. Verify the live HTML really serves the new build.
echo "==> verifying $LIVE_URL"
HTML="$WORK_DIR/live.html"
curl -sS -m 60 -x "$PROXY" -o "$HTML" "$LIVE_URL/?t=$(date +%s)"
if grep -q "每日简报" "$HTML" && ! grep -q "Daily Brief" "$HTML"; then
  echo "OK: live site serves the new build"
else
  echo "WARN: live HTML markers look stale, check $HTML" >&2
fi
echo "version_id    : $VERSION_ID"
echo "deployment_id : $DEPLOYMENT_ID"
echo "live_url      : $LIVE_URL"
