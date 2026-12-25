-- 002: Vector index tuning, HOT fillfactor, autovacuum tuning, and repo-scoped RLS.
-- Safe to run as Neon default owner role (neondb_owner); no CREATE ROLE statements here.

-- 1. Replace broad HNSW index with a smaller, faster partial HNSW index (active embedded rows only)
DROP INDEX IF EXISTS idx_awesome_items_vec;
CREATE INDEX idx_awesome_items_vec ON awesome_items
  USING hnsw (embedding halfvec_cosine_ops)
  WITH (m = 16, ef_construction = 64)
  WHERE status = 'active' AND embedding IS NOT NULL;

-- 2. Partial index for 100-PR calibration (open/unsynced PRs only) & TTL cache cleanup
CREATE INDEX IF NOT EXISTS idx_pr_audits_pending
  ON pr_audits (repo, pr_number)
  WHERE actual_outcome IS NULL;

CREATE INDEX IF NOT EXISTS idx_url_cache_fetched
  ON url_cache (fetched_at);

-- 3. HOT updates (fillfactor) + tighter autovacuum thresholds for high-churn tables
ALTER TABLE awesome_items SET (
  fillfactor = 85,
  autovacuum_vacuum_scale_factor = 0.05,
  autovacuum_analyze_scale_factor = 0.02
);

ALTER TABLE url_cache SET (
  fillfactor = 85,
  autovacuum_vacuum_scale_factor = 0.05,
  autovacuum_analyze_scale_factor = 0.02
);

ALTER TABLE pr_audits SET (
  autovacuum_vacuum_scale_factor = 0.05,
  autovacuum_analyze_scale_factor = 0.02
);

-- 4. Repo-scoped Row-Level Security for non-owner runtime roles (owner/migrator bypasses RLS)
ALTER TABLE awesome_items ENABLE ROW LEVEL SECURITY;
ALTER TABLE section_centroids ENABLE ROW LEVEL SECURITY;
ALTER TABLE pr_audits ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS awesome_items_repo_rls ON awesome_items;
CREATE POLICY awesome_items_repo_rls ON awesome_items
  USING (repo = current_setting('app.repo', true))
  WITH CHECK (repo = current_setting('app.repo', true));

DROP POLICY IF EXISTS section_centroids_repo_rls ON section_centroids;
CREATE POLICY section_centroids_repo_rls ON section_centroids
  USING (repo = current_setting('app.repo', true))
  WITH CHECK (repo = current_setting('app.repo', true));

DROP POLICY IF EXISTS pr_audits_repo_rls ON pr_audits;
CREATE POLICY pr_audits_repo_rls ON pr_audits
  USING (repo = current_setting('app.repo', true))
  WITH CHECK (repo = current_setting('app.repo', true));
