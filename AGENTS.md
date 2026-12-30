# Agent Operating Contract

## Project Overview

`dalisoft/awesome-ci-action` is a reusable GitHub Actions CI workflow and zero-dependency Bun TypeScript engine for auditing pull requests on `awesome-*` repositories.

- **Runtime:** Bun `1.5+` using built-in `bun:sqlite` (`:memory:`), `Bun.SQL` (optional Postgres), and `Bun.YAML.parse`.
- **Zero runtime dependencies:** Do NOT add runtime packages to `dependencies` in `package.json` unless strictly unavoidable and explicitly approved.
- **Dev toolchain:** TypeScript `7.1+`, Biome `2.6+`, `rumdl`, `lefthook` (`skip_lfs: true`).

## Directory Map & Size Budget

Keep folders alphabetically sorted and modules small and single-responsibility:

- **Target file size:** `< 50` LoC (best), `< 90` LoC (ideal), `< 150` LoC (max). Split files before they grow past ~150 LoC.
- `sql/001_init.sql` — optional Neon Postgres schema (`pgvector` `halfvec(2048)` HNSW, `tsvector` GIN, `pg_trgm`, `url_cache`, `pr_audits`).
- `src/checks/` — pure zero-token deterministic checks (`account.ts`, `diff.ts`, `entry.ts`, `local-index.ts`, `pr.ts`, `project.ts`, `table.ts`, `url.ts`).
- `src/cli/` — thin CLI entrypoints (`preflight.ts`, `audit-pr.ts`, `calibrate.ts`, `migrate.ts`, `maintain.ts`, `env.ts`).
- `src/config/` — `AuditConfig` types/defaults, `Bun.YAML` + env loader, URL key normalization.
- `src/db/` — optional `Bun.SQL` client, dedup, URL cache, PR audit logging.
- `src/github/` — GitHub REST helpers, PR reviews with prior-review state tracking, Markdown formatters.
- `src/providers/` — provider-agnostic `LLM_BASE_URL` / `LLM_API_KEY` clients (`vision.ts` default `gpt-6-luna` `high`, `html-md.ts`, `firecrawl.ts`, `inspect-cached.ts`, `score.ts`, `verdict.ts`, `llm.ts`).
- `tests/` — fast offline `bun test` unit tests (no network/DB required; must stay under ~50ms total).
- `.github/workflows/awesome-audit.yml` — reusable `workflow_call` pipeline.
- `.github/workflows/ci.yml` — self-CI for this repository.

## Strict Security Invariants

1. **Secrets boundary:** Never read, print, log, or commit `.env*`, tokens, API keys, or GPG private keys.
2. **Safe `pull_request_target`:**
   - Trusted scripts and configs MUST come only from the base branch or `dalisoft/awesome-ci-action`.
   - PR head (`./pr`) is checked out with `persist-credentials: false` and treated strictly as plain data (`README.md`). Never execute any file from `./pr`.
   - Never interpolate untrusted PR fields (`title`, `body`, `head.ref`) directly inside `run:` shell commands — always pass via `env:`.
   - Never reference `secrets.*` inside job-level `if:` expressions (GitHub Actions rejects the workflow at parse time); check empty env vars inside the step instead.
3. **Zero-token pre-flight short-circuit:** `preflight` MUST run without `DATABASE_URL`, `FIRECRAWL_API_KEY`, or `LLM_API_KEY`. If any deterministic check fails, post `REQUEST_CHANGES` and set `passed=false` so `product-audit` and auto-merge never execute. CI stays green because the review blocks the merge (branch protection MUST require an approving review); exit non-zero only when the review could not be posted.
4. **Prompt injection defense:** Keep scraped webpage text inside `<untrusted_webpage>` tags, validate VLM JSON strictly, and never let LLM output bypass deterministic gates (`allowed_files`, `signed_commits`, `account_age`, `project_age`, `dedup`, `UNSAFE_ALLOW_AUTO_MERGE === '1'`).
5. **Authorized skip:** Always skip `preflight` and `product-audit` for `authorized_access` (`dalisoft`, `dependabot[bot]`).

## Code Style & Quality Gates

- **Formatter & Linter:** Biome (`biome.json`, `useEditorconfig: true`, single quotes, no trailing commas, `lineWidth: 80`, `useSortedKeys: "on"`, `useSortedPackageJson: "on"`, `organizeImports: "on"`, `noExplicitAny: "error"`, `noUnusedVariables: "error"`).
- **Markdown:** `rumdl` (`.rumdl.toml`, `MD060` `aligned-no-space`, `MD075`).
- **Commits:** Atomic per-change Conventional Commits (`feat`, `fix`, `chore`, `refactor`, `test`, `docs`), **GPG-signed (`git commit -S`)**, on branch `main`.
- **Dependencies:** Keep all npm devDependencies and GitHub Actions (`actions/checkout`, `oven-sh/setup-bun`, `rvben/rumdl`) pinned to latest releases; Dependabot uses `versioning-strategy: increase`.

## Verification Commands

Run before pushing any change:

```bash
bun run check      # Biome format + lint + sorted keys
bun run lint:md    # rumdl markdown lint
bun run typecheck  # TypeScript 7 strict check
bun test           # Bun unit tests
```
