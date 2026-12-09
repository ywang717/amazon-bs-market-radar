#!/usr/bin/env bash
# Deploy the market radar dashboard to your own Cloudflare account.
#
# This is the ChatGPT-Sites-independent path: the site is a normal Cloudflare
# Worker (vinext build output in web/dist) that only needs a D1 database, so it
# runs on the Workers free plan. Bindings are injected into the wrangler config
# that the build generates in web/dist/server/wrangler.json.
#
# Local settings (gitignored) live in .local/cloudflare-deploy.env:
#   CF_WORKER_NAME        Worker name, also the workers.dev subdomain label
#   CF_D1_NAME            D1 database name
#   CF_D1_ID              D1 database uuid (wrangler d1 list)
#   CF_R2_BUCKET          optional: R2 bucket name for report storage
#   CF_SYNC_SECRET_FILE   optional: file holding the SYNC_SECRET value
#   CF_ALLOWED_CATEGORIES optional: comma list; the sync API ignores other categories
#   CF_KV_ID              optional: KV namespace id for pre-rendered page HTML
#
# Usage:
#   scripts/deploy-cloudflare.sh                 # build + deploy + migrate + secret
#   scripts/deploy-cloudflare.sh --skip-build    # reuse the current web/dist
#   scripts/deploy-cloudflare.sh --deploy-only   # skip migrations and secret setup
set -euo pipefail

ROOT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
WEB_DIR="$ROOT_DIR/web"
ENV_FILE="$ROOT_DIR/.local/cloudflare-deploy.env"
CONFIG="$WEB_DIR/dist/server/wrangler.json"

SKIP_BUILD=0
DEPLOY_ONLY=0
for arg in "$@"; do
  case "$arg" in
    --skip-build) SKIP_BUILD=1 ;;
    --deploy-only) DEPLOY_ONLY=1; SKIP_BUILD=1 ;;
    -h|--help) sed -n '2,24p' "${BASH_SOURCE[0]}"; exit 0 ;;
    *) echo "unknown argument: $arg" >&2; exit 2 ;;
  esac
done

[[ -f "$ENV_FILE" ]] || { echo "missing $ENV_FILE" >&2; exit 1; }
# shellcheck disable=SC1090
set -a; . "$ENV_FILE"; set +a

: "${CF_WORKER_NAME:?CF_WORKER_NAME is required}"
: "${CF_D1_NAME:?CF_D1_NAME is required}"
: "${CF_D1_ID:?CF_D1_ID is required}"
CF_R2_BUCKET="${CF_R2_BUCKET:-}"
CF_SYNC_SECRET_FILE="${CF_SYNC_SECRET_FILE:-}"
CF_ALLOWED_CATEGORIES="${CF_ALLOWED_CATEGORIES:-}"
CF_KV_ID="${CF_KV_ID:-}"

wrangler() { ( cd "$WEB_DIR" && npx wrangler "$@" ); }

echo "worker : $CF_WORKER_NAME"
echo "d1     : $CF_D1_NAME ($CF_D1_ID)"
echo "r2     : ${CF_R2_BUCKET:-<none>}"

if [[ "$SKIP_BUILD" -eq 0 ]]; then
  echo "==> building web/"
  ( cd "$WEB_DIR" && npm run build )
fi
[[ -f "$CONFIG" ]] || { echo "missing build output: $CONFIG" >&2; exit 1; }

# The build hard-codes the platform placeholder bindings; replace them with the
# real account resources. The archive layout stays untouched so the same dist
# can still be published to a ChatGPT Site if needed.
echo "==> injecting bindings"
node -e '
  const fs = require("fs");
  const [configPath, name, d1Name, d1Id, r2Bucket, allowedCategories, kvId] = process.argv.slice(1);
  const cfg = JSON.parse(fs.readFileSync(configPath, "utf8"));
  cfg.name = name;
  cfg.d1_databases = [{
    binding: "DB",
    database_name: d1Name,
    database_id: d1Id,
    migrations_dir: "../../drizzle",
  }];
  cfg.r2_buckets = r2Bucket
    ? [{ binding: "REPORTS", bucket_name: r2Bucket }]
    : [];
  if (allowedCategories) cfg.vars = { ...(cfg.vars || {}), SYNC_ALLOWED_CATEGORIES: allowedCategories };
  cfg.kv_namespaces = kvId ? [{ binding: "PREGEN", id: kvId }] : [];
  fs.writeFileSync(configPath, JSON.stringify(cfg, null, 1) + "\n");
' "$CONFIG" "$CF_WORKER_NAME" "$CF_D1_NAME" "$CF_D1_ID" "$CF_R2_BUCKET" "$CF_ALLOWED_CATEGORIES" "$CF_KV_ID"

echo "==> deploying"
DEPLOY_OUT="$(wrangler deploy --config dist/server/wrangler.json 2>&1)"
echo "$DEPLOY_OUT" | tail -12
WORKER_URL="$(echo "$DEPLOY_OUT" | grep -oE 'https://[A-Za-z0-9.-]+\.workers\.dev' | tail -1)"
WORKER_URL="${WORKER_URL:-https://$CF_WORKER_NAME.workers.dev}"

if [[ "$DEPLOY_ONLY" -eq 0 ]]; then
  # A database seeded from a dump can already have every table while the
  # wrangler journal is empty; record those migrations instead of re-running them.
  HAS_SCHEMA="$(wrangler d1 execute DB --remote --config dist/server/wrangler.json --json \
    --command "SELECT COUNT(*) AS c FROM sqlite_master WHERE type='table' AND name='snapshots'" 2>/dev/null \
    | node -e 'let s="";process.stdin.on("data",d=>s+=d).on("end",()=>{try{console.log(JSON.parse(s)[0].results[0].c)}catch{console.log(0)}})')"

  if [[ "$HAS_SCHEMA" == "1" ]]; then
    echo "==> schema present, recording migrations in the journal"
    PENDING="$(wrangler d1 migrations list DB --remote --config dist/server/wrangler.json 2>/dev/null \
      | sed -n 's/^│ \([0-9a-z_]*\.sql\) .*│$/\1/p' | tr '\n' ' ')"
    if [[ -n "${PENDING// /}" ]]; then
      VALUES="$(node -e 'const xs=process.argv.slice(1).filter(Boolean);console.log(xs.map(x=>"(\x27"+x+"\x27)").join(","))' $PENDING)"
      wrangler d1 execute DB --remote --config dist/server/wrangler.json \
        --command "INSERT OR IGNORE INTO d1_migrations (name) VALUES $VALUES" >/dev/null
      echo "    recorded: $PENDING"
    fi
  else
    echo "==> applying migrations"
    yes | wrangler d1 migrations apply DB --remote --config dist/server/wrangler.json
  fi

  if [[ -n "$CF_SYNC_SECRET_FILE" && -f "$ROOT_DIR/$CF_SYNC_SECRET_FILE" ]]; then
    echo "==> uploading SYNC_SECRET"
    ( cd "$WEB_DIR" && npx wrangler secret put SYNC_SECRET --config dist/server/wrangler.json \
        < "$ROOT_DIR/$CF_SYNC_SECRET_FILE" ) 2>&1 | tail -3
  else
    echo "==> no SYNC_SECRET file, skipping (sync API stays disabled)"
  fi
fi

echo "done: $WORKER_URL"
