-- Neon Postgres schema for dalisoft/awesome-audit
-- Supports pgvector (halfvec up to 4000d HNSW), FTS (tsvector GIN), and fuzzy dedup (pg_trgm).

CREATE EXTENSION IF NOT EXISTS vector;
CREATE EXTENSION IF NOT EXISTS pg_trgm;

CREATE TABLE IF NOT EXISTS awesome_items (
  id BIGSERIAL PRIMARY KEY,
  repo TEXT NOT NULL,
  url_key TEXT NOT NULL,
  url TEXT NOT NULL,
  host TEXT NOT NULL,
  title TEXT NOT NULL,
  description TEXT NOT NULL DEFAULT '',
  section TEXT NOT NULL DEFAULT '',
  status TEXT NOT NULL DEFAULT 'active', -- 'active' | 'rejected_pr' | 'removed_git' | 'bad_status'
  source_ref TEXT NOT NULL DEFAULT '',
  embedding halfvec(2048),
  fts tsvector GENERATED ALWAYS AS (
    setweight(to_tsvector('english', coalesce(title, '')), 'A') ||
    setweight(to_tsvector('english', coalesce(section, '')), 'B') ||
    setweight(to_tsvector('english', coalesce(description, '')), 'C') ||
    setweight(to_tsvector('simple', coalesce(url_key, '')), 'D')
  ) STORED,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (repo, url_key)
);

CREATE INDEX IF NOT EXISTS idx_awesome_items_repo_status ON awesome_items (repo, status);
CREATE INDEX IF NOT EXISTS idx_awesome_items_fts ON awesome_items USING GIN (fts);
CREATE INDEX IF NOT EXISTS idx_awesome_items_url_trgm ON awesome_items USING GIN (url_key gin_trgm_ops);
CREATE INDEX IF NOT EXISTS idx_awesome_items_title_trgm ON awesome_items USING GIN (title gin_trgm_ops);
CREATE INDEX IF NOT EXISTS idx_awesome_items_vec ON awesome_items USING hnsw (embedding halfvec_cosine_ops);

CREATE TABLE IF NOT EXISTS section_centroids (
  repo TEXT NOT NULL,
  section TEXT NOT NULL,
  item_count INT NOT NULL DEFAULT 0,
  centroid halfvec(2048) NOT NULL,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  PRIMARY KEY (repo, section)
);

CREATE TABLE IF NOT EXISTS url_cache (
  url_key TEXT PRIMARY KEY,
  url TEXT NOT NULL,
  final_url TEXT NOT NULL DEFAULT '',
  http_status INT NOT NULL DEFAULT 0,
  alive BOOLEAN NOT NULL DEFAULT FALSE,
  domain_age_days INT,
  gh_repo TEXT,
  gh_stars INT,
  gh_archived BOOLEAN,
  gh_created_at TIMESTAMPTZ,
  gh_pushed_at TIMESTAMPTZ,
  main_markdown TEXT NOT NULL DEFAULT '',
  pricing_url TEXT NOT NULL DEFAULT '',
  pricing_markdown TEXT NOT NULL DEFAULT '',
  vlm_json JSONB,
  fetched_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS pr_audits (
  id BIGSERIAL PRIMARY KEY,
  repo TEXT NOT NULL,
  pr_number INT NOT NULL,
  commit_sha TEXT NOT NULL,
  author TEXT NOT NULL,
  url_key TEXT NOT NULL DEFAULT '',
  url TEXT NOT NULL DEFAULT '',
  target_section TEXT NOT NULL DEFAULT '',
  predicted_section TEXT NOT NULL DEFAULT '',
  account_age_days INT,
  project_age_days INT,
  author_starred BOOLEAN,
  embed_score REAL,
  decision_score REAL,
  fit_score REAL,
  verdict TEXT NOT NULL, -- 'AUTO_MERGE' | 'NEEDS_REVIEW' | 'REJECT'
  shadow_mode BOOLEAN NOT NULL DEFAULT TRUE,
  auto_merged BOOLEAN NOT NULL DEFAULT FALSE,
  reasons JSONB NOT NULL DEFAULT '[]'::jsonb,
  vlm_json JSONB,
  actual_outcome TEXT, -- 'merged' | 'closed_unmerged' | NULL (open)
  outcome_synced_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (repo, pr_number, commit_sha)
);

CREATE INDEX IF NOT EXISTS idx_pr_audits_repo_pr ON pr_audits (repo, pr_number);
CREATE INDEX IF NOT EXISTS idx_pr_audits_calibration ON pr_audits (repo, verdict, actual_outcome);
