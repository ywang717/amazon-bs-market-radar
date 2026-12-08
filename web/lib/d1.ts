import { env } from "cloudflare:workers";

export function getD1() {
  if (!env.DB) throw new Error("Dashboard database unavailable");
  return env.DB as D1Database;
}

export function getReportsBucket() {
  if (!env.REPORTS) throw new Error("Dashboard report storage unavailable");
  return env.REPORTS as R2Bucket;
}

// Schema DDL is idempotent but costs CPU on every request; run it once per
// isolate. Workers free plan gives 10ms CPU per request, so this matters.
let schemaReady: Promise<void> | null = null;

export async function ensureSchema(db: D1Database) {
  schemaReady ??= applySchema(db).catch((error: unknown) => {
    schemaReady = null;
    throw error;
  });
  return schemaReady;
}

async function applySchema(db: D1Database) {
  const statements = [
    `CREATE TABLE IF NOT EXISTS garden_review_versions (marketplace TEXT NOT NULL, asin TEXT NOT NULL, category_key TEXT NOT NULL, revision INTEGER NOT NULL, published INTEGER NOT NULL, status TEXT NOT NULL, content_json TEXT NOT NULL, public_json TEXT NOT NULL, updated_at TEXT NOT NULL, PRIMARY KEY(marketplace,asin,category_key,revision))`,
    `CREATE INDEX IF NOT EXISTS idx_garden_review_lookup ON garden_review_versions(marketplace,asin,category_key,revision DESC)`,
    `CREATE TABLE IF NOT EXISTS snapshots (market_date TEXT PRIMARY KEY, observed_at TEXT NOT NULL, receipt_sha256 TEXT NOT NULL UNIQUE, public_status TEXT NOT NULL, complete_category_count INTEGER NOT NULL, imported_at TEXT NOT NULL)`,
    `CREATE TABLE IF NOT EXISTS category_capture_receipts (market_date TEXT NOT NULL, category_key TEXT NOT NULL, receipt_sha256 TEXT NOT NULL, observed_at TEXT NOT NULL, PRIMARY KEY (market_date, category_key))`,
    `CREATE TABLE IF NOT EXISTS market_sync_guard (guard_key TEXT PRIMARY KEY, conflict INTEGER NOT NULL, CONSTRAINT market_sync_guard_check CHECK (conflict = 0))`,
    `CREATE TABLE IF NOT EXISTS category_days (market_date TEXT NOT NULL, category_key TEXT NOT NULL, source_url TEXT NOT NULL, observation_count INTEGER NOT NULL, complete INTEGER NOT NULL, missing_ranks_json TEXT NOT NULL, PRIMARY KEY (market_date, category_key))`,
    `CREATE TABLE IF NOT EXISTS observations (market_date TEXT NOT NULL, category_key TEXT NOT NULL, rank INTEGER NOT NULL, asin TEXT NOT NULL, title TEXT NOT NULL, url TEXT NOT NULL, price REAL, rating REAL, reviews INTEGER, PRIMARY KEY (market_date, category_key, rank))`,
    `CREATE TABLE IF NOT EXISTS observation_discounts (market_date TEXT NOT NULL, category_key TEXT NOT NULL, rank INTEGER NOT NULL, has_discount INTEGER, discounts_json TEXT NOT NULL, PRIMARY KEY (market_date, category_key, rank))`,
    `CREATE TABLE IF NOT EXISTS reports (key TEXT PRIMARY KEY, market_date TEXT NOT NULL, category_key TEXT, segment_key TEXT, kind TEXT NOT NULL, title TEXT NOT NULL, byte_count INTEGER NOT NULL, uploaded_at TEXT NOT NULL)`,
    `CREATE TABLE IF NOT EXISTS analysis_reports (key TEXT PRIMARY KEY, report_kind TEXT NOT NULL, market_date TEXT NOT NULL, category_key TEXT, segment_key TEXT, generated_at TEXT NOT NULL, generator_version TEXT NOT NULL, content_sha256 TEXT NOT NULL, content_json TEXT NOT NULL, imported_at TEXT NOT NULL)`,
    `CREATE TABLE IF NOT EXISTS seller_intelligence_reports (key TEXT PRIMARY KEY, report_kind TEXT NOT NULL, profile TEXT NOT NULL, market_date TEXT NOT NULL, category_key TEXT, segment_key TEXT, generated_at TEXT NOT NULL, generator_version TEXT NOT NULL, content_sha256 TEXT NOT NULL, content_json TEXT NOT NULL, imported_at TEXT NOT NULL)`,
    `CREATE TABLE IF NOT EXISTS product_metadata (marketplace TEXT NOT NULL, asin TEXT NOT NULL, product_type TEXT NOT NULL, classification_confidence TEXT NOT NULL, classification_rule_id TEXT, classification_rule_version TEXT NOT NULL, classification_evidence_json TEXT NOT NULL, raw_brand TEXT, normalized_brand TEXT, normalized_brand_key TEXT, brand_alias_rule_id TEXT, brand_source TEXT NOT NULL, first_seen_market_date TEXT NOT NULL, last_seen_market_date TEXT NOT NULL, PRIMARY KEY (marketplace, asin))`,
    `CREATE TABLE IF NOT EXISTS product_metadata_brand_conflict_guard (guard_key TEXT PRIMARY KEY, conflict INTEGER NOT NULL, CONSTRAINT product_metadata_brand_conflict_guard_check CHECK (conflict = 0))`,
    `CREATE INDEX IF NOT EXISTS idx_observations_asin_date ON observations (asin, market_date)`,
    `CREATE INDEX IF NOT EXISTS idx_category_days_key_date ON category_days (category_key, market_date)`,
    `CREATE INDEX IF NOT EXISTS idx_analysis_reports_market_date ON analysis_reports (market_date DESC, report_kind, category_key)`,
    `CREATE INDEX IF NOT EXISTS idx_seller_intelligence_reports_market_date ON seller_intelligence_reports (market_date DESC, report_kind, profile, category_key)`,
    `CREATE INDEX IF NOT EXISTS idx_product_metadata_type ON product_metadata (product_type)`,
    `CREATE INDEX IF NOT EXISTS idx_product_metadata_brand ON product_metadata (normalized_brand_key)`,
  ];
  await db.batch(statements.map((sql) => db.prepare(sql)));
  for (const table of ["reports", "analysis_reports", "seller_intelligence_reports"]) {
    try { await db.prepare(`ALTER TABLE ${table} ADD COLUMN segment_key TEXT`).run(); } catch { /* Existing deployments already have the nullable column. */ }
  }
}
