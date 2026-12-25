-- Optional least-privilege grants for a dedicated Neon runtime role (`awesome_ci`).
-- 1. Create role `awesome_ci` in the Neon Console (Branches -> Roles).
-- 2. Run this script once as `neondb_owner` on the direct Neon endpoint.

GRANT USAGE ON SCHEMA public TO awesome_ci;
GRANT SELECT, INSERT, UPDATE, DELETE ON awesome_items, section_centroids, url_cache, pr_audits TO awesome_ci;
GRANT USAGE, SELECT ON ALL SEQUENCES IN SCHEMA public TO awesome_ci;

-- Guardrails against runaway queries burning Neon compute credits
ALTER ROLE awesome_ci SET statement_timeout = '15s';
ALTER ROLE awesome_ci SET lock_timeout = '5s';
ALTER ROLE awesome_ci SET idle_in_transaction_session_timeout = '30s';
