# awesome-ci-action

[![CI](https://github.com/dalisoft/awesome-ci-action/actions/workflows/ci.yml/badge.svg)](https://github.com/dalisoft/awesome-ci-action/actions/workflows/ci.yml)
[![License: MIT](https://img.shields.io/badge/License-MIT-blue.svg)](LICENSE)
[![Runtime: Bun](https://img.shields.io/badge/Runtime-Bun%201.5+-f472b6.svg)](https://bun.sh)
[![TypeScript: 7](https://img.shields.io/badge/TypeScript-7.1+-3178c6.svg)](https://www.typescriptlang.org)
[![Zero Dependencies](https://img.shields.io/badge/Runtime%20Deps-0-22c55e.svg)](#architecture)

Reusable GitHub Actions CI for `awesome-*` lists with a **zero-token deterministic pre-flight gate**, **Neon Postgres (`pgvector` + FTS + `pg_trgm`)**, **Firecrawl** (`main` + `/pricing`), **Vision**, and **Decision** scoring — built on **zero-dependency Bun (`Bun.SQL` + `Bun.YAML`)**.

## Pipeline

```text
PR opened / updated
  │
  ├── Maintainer / dependabot[bot] ──▶ Lint ──▶ LGTM / Dependabot Auto-merge (skips audit)
  │
  └── External contributor
        │
        ▼
  [1] PR Lint (rumdl)
        │
        ▼
  [2] Zero-Token Pre-Flight Gate (no DB, no Firecrawl, no LLM)
      • Signed commits · Allowed files (README.md only)
      • PR title / commits / branch (optional conventional-commits preset)
      • Account age >= 45d · Starred repo check
      • URL rules (HTTPS, no UTM/ref, no shorteners/blocked hosts)
      • Local README dedup · Section & description bounds
      • Project/domain age >= 45d (GitHub API / free RDAP) · Active repo & min stars
        │
        ├── Any failure ──▶ REQUEST_CHANGES with exact fix hints (0 tokens spent)
        │
        ▼ All green
  [3] Product Audit (Neon Postgres + Firecrawl + Vision + Decision)
      • Neon exact + pg_trgm fuzzy dedup (README, rejected PRs, removed git history)
      • Firecrawl main + /pricing (markdown + screenshots, 14d cache in Neon url_cache)
      • Vision audit (strict anti-prompt-injection framing)
      • Hybrid fitScore: 50% pgvector Embed (pplx-embed-v2-9b) + 50% Decision (jev-1.16)
      • Updatable PR comment + Neon pr_audits telemetry
        │
        ├── Shadow mode (default) ──▶ Comment only (100-PR calibration)
        └── UNSAFE_ALLOW_AUTO_MERGE == '1' & verdict == AUTO_MERGE ──▶ Approve & Squash Merge
```

## Quick Start

### 1. Add `.github/workflows/ci.yml` to your awesome repo

```yaml
name: CI

on:
  push:
    branches: [master]
  pull_request_target:
    branches: [master]
    types: [opened, reopened, synchronize, ready_for_review]
  workflow_dispatch:

permissions: {}

concurrency:
  group: ci-${{ github.event.pull_request.number || github.ref }}
  cancel-in-progress: true

jobs:
  audit:
    uses: dalisoft/awesome-ci-action/.github/workflows/awesome-audit.yml@main
    with:
      config_path: .github/awesome-audit.yml
      minimum_account_age: 45
      minimum_project_age: 45
      require_starred: true
      signed_commits: true
      auto_merge: ${{ vars.UNSAFE_ALLOW_AUTO_MERGE == '1' }}
      reviewer: |
        name: Awesome Audit Bot
        email: bot@dalisoft.dev
    secrets:
      DATABASE_URL: ${{ secrets.NEON_DATABASE_URL }}
      LLM_BASE_URL: ${{ secrets.LLM_BASE_URL }}
      LLM_API_KEY: ${{ secrets.LLM_API_KEY }}
      FIRECRAWL_API_KEY: ${{ secrets.FIRECRAWL_API_KEY }}
      REVIEWER_GPG_KEY: ${{ secrets.REVIEWER_GPG_KEY }}
      REVIEWER_GPG_PASSPHRASE: ${{ secrets.REVIEWER_GPG_PASSPHRASE }}
      REVIEWER_TOKEN: ${{ secrets.REVIEWER_TOKEN }}
```

### 2. Add `.github/awesome-audit.yml` to your awesome repo

```yaml
minimum_account_age: 45
minimum_project_age: 45
minimum_github_stars: 15
require_starred: true
signed_commits: true
auto_merge_min_score: 0.88

pr:
  presets: conventional-commits
  title: skip    # check | skip (default: skip)
  commits: skip  # check | skip (default: skip)
  branch: skip   # check | skip (default: skip)

reviewer:
  name: Awesome Audit Bot
  email: bot@dalisoft.dev

models:
  embed: perplexity/pplx-embed-v2-context-9b
  embed_dim: 2048
  vision: gemini-3-8-flash
  decision: typesafeai-jev-1-16-0

criteria:
  include: >
    Active, legitimate product or open-source project that belongs in this list
  exclude: >
    Dead site, parked domain, low-effort wrapper, spam, duplicate, or off-topic
```

Ready-to-use configs for `awesome-hosting`, `awesome-ai-coding`, `awesome-cms`, and `awesome-ui-libraries` are in [`examples/`](examples/).

## Workflow Inputs & Secrets

### Inputs (`with:`)

| Input                 | Type      | Default                     | Description                                                    |
|-----------------------|-----------|-----------------------------|----------------------------------------------------------------|
| `config_path`         | `string`  | `.github/awesome-audit.yml` | Path to per-repo YAML config                                   |
| `minimum_account_age` | `number`  | `45`                        | Minimum submitter GitHub account age (days)                    |
| `minimum_project_age` | `number`  | `45`                        | Minimum GitHub repo or RDAP domain age (days)                  |
| `require_starred`     | `boolean` | `true`                      | Verify PR author starred the repository                        |
| `signed_commits`      | `boolean` | `true`                      | Require verified GPG/SSH commit signatures                     |
| `auto_merge`          | `boolean` | `false`                     | Pass `${{ vars.UNSAFE_ALLOW_AUTO_MERGE == '1' }}`              |
| `reviewer`            | `string`  | YAML object                 | `name` and `email` YAML object                                 |
| `pr`                  | `string`  | `""`                        | Optional YAML object (`presets`, `title`, `commits`, `branch`) |
| `maintainer_login`    | `string`  | `dalisoft`                  | Maintainer username (skips external audit)                     |
| `audit_ref`           | `string`  | `main`                      | Branch or tag of `dalisoft/awesome-ci-action`                  |

### Secrets (`secrets:`)

| Secret                    | Required | Description                                                            |
|---------------------------|----------|------------------------------------------------------------------------|
| `DATABASE_URL`            | Optional | Neon Postgres URL (`pgvector` + `pg_trgm` + `url_cache` + `pr_audits`) |
| `LLM_BASE_URL`            | Optional | Neon AI Gateway or any OpenAI-compatible gateway URL                   |
| `LLM_API_KEY`             | Optional | API key for `LLM_BASE_URL`                                             |
| `FIRECRAWL_API_KEY`       | Optional | Firecrawl API key (falls back to plain `fetch()` if omitted)           |
| `REVIEWER_GPG_KEY`        | Optional | Armored GPG private key for signed bot commits                         |
| `REVIEWER_GPG_PASSPHRASE` | Optional | Passphrase for `REVIEWER_GPG_KEY`                                      |
| `REVIEWER_TOKEN`          | Optional | Custom PAT/App token (defaults to `GITHUB_TOKEN`)                      |

## Neon Postgres & 100-PR Shadow Calibration

1. **Migrate schema once** (`awesome_items`, `section_centroids`, `url_cache`, `pr_audits`):

   ```bash
   DATABASE_URL="postgres://..." bun run migrate
   ```

2. **Initial repo sync** (also runs automatically on `push` to `master`):

   ```bash
   DATABASE_URL="postgres://..." LLM_BASE_URL="..." LLM_API_KEY="..." \
     bun run sync --repo=dalisoft/awesome-hosting --readme=../awesome-hosting/README.md --config=examples/awesome-hosting.yml
   ```

3. **Calibrate after 100 closed PRs** (compares shadow verdicts in `pr_audits` against your real merges/closes):

   ```bash
   DATABASE_URL="postgres://..." GITHUB_TOKEN="..." \
     bun run calibrate --repo=dalisoft/awesome-hosting
   ```

   Once `AUTO_MERGE` precision is **>= 98%**, set repository variable `UNSAFE_ALLOW_AUTO_MERGE=1`.

## Security Model

- **Safe `pull_request_target`:** Untrusted PR head is checked out into `./pr` with `persist-credentials: false` and read strictly as plain text (`README.md` only). No fork code is ever executed.
- **Disallowed file guard:** External PRs modifying any file outside `allowed_files` (`README.md`) fail pre-flight immediately.
- **No shell injection:** `PR_TITLE`, `PR_HEAD_REF`, and `PR_AUTHOR` are passed via `env:` only, never interpolated into `run:` shell commands.
- **Prompt injection defense:** Scraped webpage text is isolated inside `<untrusted_webpage>` delimiters; all hard gates are deterministic TypeScript checks.

## Architecture

Zero runtime npm dependencies — uses built-in **`Bun.SQL`** and **`Bun.YAML`**:

- `src/checks/` — account age, starred check, README diff parser, URL hygiene, PR conventions, GitHub/RDAP project age
- `src/cli/` — `preflight.ts`, `audit-pr.ts`, `sync-db.ts`, `calibrate.ts`, `migrate.ts`
- `src/config/` — defaults, YAML + env loader, URL normalization
- `src/db/` — Neon Postgres client, dedup, `pgvector` section matching, URL cache, PR audit telemetry
- `src/github/` — GitHub REST helpers, updatable comments, Markdown report formatters
- `src/providers/` — Firecrawl, Vision VLM, Embeddings, Decision API (`systemone` / `decisions`), hybrid scorer

## Development

```bash
bun install        # dev tools only (Biome, TypeScript 7, Lefthook)
bun run check      # Biome format + lint + sorted keys/imports
bun run lint:md    # rumdl markdown lint
bun run typecheck  # TypeScript 7 strict check
bun test           # fast unit tests (~15ms)
```

## License

[MIT](LICENSE) © 2026 Davlatjon Shavkatov
