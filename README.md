# awesome-ci-action

Reusable GitHub Actions CI + zero-dependency Bun audit engine for `dalisoft/awesome-*` repositories, backed by **Neon Postgres (`Bun.SQL` + `pgvector` + FTS + `pg_trgm`)**, **Neon AI Gateway** (or any OpenAI-compatible `LLM_BASE_URL`), and **Firecrawl**.

## Pipeline

1. **Formal Gates (`$0`):** `rumdl` markdown lint, verified signed commits, allowed-files check (`README.md` only for external PRs), submitter account age (`>= 45d`), author starred repo check.
2. **Project Health & Dedup (`$0`):** Exact + `pg_trgm` fuzzy dedup against Neon Postgres (active README, rejected PRs, removed git history), GitHub `stars`/`archived`/`created_at` OR free official **RDAP** domain age (`>= 45d`).
3. **Visual + Hybrid Fit Audit:** Firecrawl `main` + `/pricing` (markdown + screenshots, cached 14d in Neon `url_cache`) → Vision audit (anti-prompt-injection delimited JSON) → `pplx-embed-v2-9b` section match + `typesafeai-jev-1-16-0` Decision → 50/50 hybrid `fitScore`.
4. **100-PR Shadow Mode → Auto-merge:**
   - Default (`UNSAFE_ALLOW_AUTO_MERGE != 1`): posts one updatable review comment (`🟢 WOULD AUTO-MERGE` / `🟡 NEEDS REVIEW` / `🔴 LIKELY REJECT`) and logs to Neon `pr_audits`.
   - Run `bun run calibrate --repo=dalisoft/awesome-hosting` after 100 closed PRs to verify `>= 98%` precision before setting repo variable `UNSAFE_ALLOW_AUTO_MERGE=1`.

## Quick Start

```bash
bun install
DATABASE_URL=... bun run migrate
DATABASE_URL=... LLM_BASE_URL=... LLM_API_KEY=... bun run sync --repo=dalisoft/awesome-hosting --readme=../awesome-hosting/README.md --config=examples/awesome-hosting.yml
```
