# awesome-ci-action

[![CI](https://github.com/dalisoft/awesome-ci-action/actions/workflows/ci.yml/badge.svg)](https://github.com/dalisoft/awesome-ci-action/actions/workflows/ci.yml)
[![License: MIT](https://img.shields.io/badge/License-MIT-blue.svg)](LICENSE)
[![Runtime: Bun](https://img.shields.io/badge/Runtime-Bun%201.5+-f472b6.svg)](https://bun.sh)
[![TypeScript: 7](https://img.shields.io/badge/TypeScript-7.1+-3178c6.svg)](https://www.typescriptlang.org)
[![Zero Dependencies](https://img.shields.io/badge/Runtime%20Deps-0-22c55e.svg)](#architecture)

Reusable GitHub Actions CI for `awesome-*` lists with a **zero-token deterministic pre-flight gate** (ephemeral in-memory `bun:sqlite` FTS5 + model-free TF-IDF dedup, domain redirect & age checks), **live page + `/pricing` HTML→Markdown / Firecrawl audit**, and **single-model `gpt-6-luna` (`high`) review** — built on **zero-dependency Bun (`bun:sqlite`, `Bun.SQL`, `Bun.YAML`)**.

## Pipeline

```text
PR opened / synchronized
  │
  ├── authorized_access (dalisoft, dependabot[bot]) ──▶ Lint ──▶ LGTM / Dependabot Auto-merge
  │
  └── External contributor
        │
        ▼
  [1] PR Lint (rumdl)
        │
        ▼
  [2] Zero-Token Pre-Flight Gate (0 tokens, no DB, no Firecrawl, no LLM)
      • Signed commits · Allowed files (README.md only)
      • PR title / commits / branch (optional conventional-commits preset)
      • Account age >= 45d · Starred repo check
      • URL hygiene (HTTPS, no UTM/ref, no shorteners/blocked hosts)
      • Canonical domain redirect check (HEAD follow)
      • Ephemeral in-memory SQLite FTS5 + model-free TF-IDF dedup (exact, redirect & near-dup)
      • Parses bullets, bare autolinks (- <https://...>), and multi-column Markdown tables
      • Project/domain age >= 45d (GitHub API / RDAP) · Active repo & min stars
        │
        ├── Any failure ──▶ PR Review (REQUEST_CHANGES) with exact fix hints (0 tokens spent)
        │
        ▼ All green
  [3] Product Audit (Firecrawl or HTML→Markdown + gpt-6-luna high)
      • Scrapes homepage + PR table pricing link (or /pricing), or raw GitHub README via API
      • Converts fallback HTML to clean Markdown (strips nav/footer/scripts, keeps pricing tables)
      • Per-repo checks: English page, public pricing, self-serve signup, table price match
      • Reads prior review state on new commits to acknowledge fixes & update the verdict
      • Posts a real GitHub PR Review (APPROVE / REQUEST_CHANGES / COMMENT) in maintainer style
        with optional "This review was made on behalf of Dav." signature
        │
        ├── Shadow mode (default) ──▶ Review only (no auto-merge)
        └── UNSAFE_ALLOW_AUTO_MERGE == '1' & verdict == AUTO_MERGE ──▶ Approve & Squash Merge
```

## Quick Start

### 1. Add `.github/workflows/awesome-audit.yml` to your awesome repo

```yaml
name: Awesome Audit

on:
  pull_request_target:
    branches: [master]
    types: [opened, reopened, synchronize, ready_for_review]
  workflow_dispatch:

permissions:
  contents: write
  issues: write
  pull-requests: write

concurrency:
  group: awesome-audit-${{ github.event.pull_request.number || github.ref }}
  cancel-in-progress: true

jobs:
  audit:
    uses: dalisoft/awesome-ci-action/.github/workflows/awesome-audit.yml@main
    with:
      config_path: .github/awesome-audit.yml
      authorized_access: "dalisoft,dependabot[bot]"
      minimum_account_age: 45
      minimum_project_age: 45
      require_starred: true
      signed_commits: true
      auto_merge: ${{ vars.UNSAFE_ALLOW_AUTO_MERGE == '1' }}
      reviewer: |
        name: Awesome Audit Bot
        email: bot@dalisoft.dev
        on_behalf_of: Dav
    secrets:
      LLM_BASE_URL: ${{ secrets.LLM_BASE_URL }}
      LLM_API_KEY: ${{ secrets.LLM_API_KEY }}
      REVIEWER_TOKEN: ${{ secrets.REVIEWER_TOKEN }}
      FIRECRAWL_API_KEY: ${{ secrets.FIRECRAWL_API_KEY }}
```

### 2. Add `.github/awesome-audit.yml` to your awesome repo

```yaml
authorized_access:
  - dalisoft
  - dependabot[bot]
minimum_account_age: 45
minimum_project_age: 45
minimum_github_stars: 15
require_starred: true
signed_commits: true
auto_merge_min_score: 0.82
reject_max_score: 0.36

pr:
  presets: conventional-commits
  title: skip    # check | skip (default: skip)
  commits: skip  # check | skip (default: skip)
  branch: skip   # check | skip (default: skip)

reviewer:
  name: Awesome Audit Bot
  email: bot@dalisoft.dev
  on_behalf_of: Dav

models:
  vision: gpt-6-luna
  vision_reasoning_effort: high

checks:
  embed_weight: 0
  require_english: true
  require_public_pricing: true
  require_self_serve: true
  verify_pricing_table: true

criteria:
  include: >
    Active, legitimate product or open-source project that belongs in this list
  exclude: >
    Dead site, parked domain, low-effort wrapper, spam, duplicate, or off-topic
  extra_rules:
    - 'Add repo-specific pricing, category boundary, and formatting rules here.'
```

Ready-to-use configs for `awesome-hosting`, `awesome-ai-coding`, `awesome-cms`, and `awesome-ui-libraries` are in [`examples/`](examples/).

## Workflow Inputs & Secrets

### Inputs (`with:`)

| Input                 | Type      | Default                     | Description                                                        |
|-----------------------|-----------|-----------------------------|--------------------------------------------------------------------|
| `config_path`         | `string`  | `.github/awesome-audit.yml` | Path to per-repo YAML config                                       |
| `authorized_access`   | `string`  | `dalisoft,dependabot[bot]`  | Comma-separated logins that skip external pre-flight/product audit |
| `minimum_account_age` | `number`  | `45`                        | Minimum submitter GitHub account age (days)                        |
| `minimum_project_age` | `number`  | `45`                        | Minimum GitHub repo or RDAP domain age (days)                      |
| `require_starred`     | `boolean` | `true`                      | Verify PR author starred the repository                            |
| `signed_commits`      | `boolean` | `true`                      | Require verified GPG/SSH commit signatures                         |
| `auto_merge`          | `boolean` | `false`                     | Pass `${{ vars.UNSAFE_ALLOW_AUTO_MERGE == '1' }}`                  |
| `reviewer`            | `string`  | YAML object                 | `name`, `email`, `on_behalf_of`, and optional `style`              |
| `pr`                  | `string`  | `""`                        | Optional YAML object (`presets`, `title`, `commits`, `branch`)     |
| `maintainer_login`    | `string`  | `dalisoft`                  | Maintainer username for `maintainer-lgtm`                          |
| `audit_ref`           | `string`  | `main`                      | Branch or tag of `dalisoft/awesome-ci-action`                      |

### Secrets (`secrets:`)

| Secret                    | Required               | Description                                                                                                                            |
|---------------------------|------------------------|----------------------------------------------------------------------------------------------------------------------------------------|
| `LLM_BASE_URL`            | Required (for AI)      | Neon AI Gateway or any OpenAI-compatible gateway URL                                                                                   |
| `LLM_API_KEY`             | Required (for AI)      | API key for `LLM_BASE_URL`                                                                                                             |
| `REVIEWER_TOKEN`          | Required (own account) | Fine-grained PAT (`Pull requests: R/W`, `Issues: R/W`, `Contents: R`); falls back to `GITHUB_TOKEN` (`github-actions[bot]`) if omitted |
| `FIRECRAWL_API_KEY`       | Optional               | Enables JS rendering + screenshots (falls back to clean HTML→Markdown if omitted)                                                      |
| `DATABASE_URL`            | Optional               | Not needed by default; optional Neon Postgres URL for `url_cache` / `calibrate`                                                        |
| `REVIEWER_GPG_KEY`        | Optional               | Armored GPG private key for signed bot commits                                                                                         |
| `REVIEWER_GPG_PASSPHRASE` | Optional               | Passphrase for `REVIEWER_GPG_KEY`                                                                                                      |

## Optional Neon Postgres & Shadow Calibration

Neon Postgres is **not required** — by default, dedup and section hints run locally in an ephemeral in-memory `bun:sqlite` database. If you want persistent `url_cache` and `pr_audits` calibration:

1. **Migrate schema once:** `DATABASE_URL="postgres://..." bun run migrate`
2. **Calibrate after 100 closed PRs:** `DATABASE_URL="postgres://..." GITHUB_TOKEN="..." bun run calibrate --repo=dalisoft/awesome-hosting`
3. Once `AUTO_MERGE` precision is **>= 98%**, set repository variable `UNSAFE_ALLOW_AUTO_MERGE=1`.

## Security Model

- **Safe `pull_request_target`:** Untrusted PR head is checked out into `./pr` with `persist-credentials: false` and read strictly as plain text (`README.md` only). No fork code is ever executed.
- **Disallowed file guard:** External PRs modifying any file outside `allowed_files` (`README.md`) fail pre-flight immediately.
- **No shell injection:** `PR_TITLE`, `PR_HEAD_REF`, and `PR_AUTHOR` are passed via `env:` only, never interpolated into `run:` shell commands.
- **Prompt injection defense:** Scraped webpage text is isolated inside `<untrusted_webpage>` delimiters; all hard gates are deterministic TypeScript checks.

## Architecture

Zero runtime npm dependencies — uses built-in **`bun:sqlite`**, **`Bun.SQL`**, and **`Bun.YAML`**:

- `src/checks/` — account age, starred check, README bullet/table/autolink diff (`diff.ts`, `table.ts`), ephemeral SQLite FTS5 + model-free TF-IDF (`local-index.ts`), URL hygiene & redirect check, PR conventions, GitHub/RDAP project age, VLM check rules
- `src/cli/` — `preflight.ts`, `audit-pr.ts`, `sync-db.ts`, `calibrate.ts`, `migrate.ts`, `maintain.ts`
- `src/config/` — defaults, YAML + env loader, URL normalization
- `src/db/` — optional Neon Postgres client, dedup, `pgvector` section matching, URL cache, PR audit telemetry
- `src/github/` — GitHub REST helpers, PR reviews with prior-review state tracking, Markdown formatters
- `src/providers/` — Firecrawl, zero-dep HTML→Markdown (`html-md.ts`), Vision VLM (`gpt-6-luna`), optional Embeddings & Decision API

## Development

```bash
bun install        # dev tools only (Biome, TypeScript 7, Lefthook)
bun run check      # Biome format + lint + sorted keys/imports
bun run lint:md    # rumdl markdown lint
bun run typecheck  # TypeScript 7 strict check
bun test           # fast unit tests (~15ms)
```

## License

[MIT](LICENSE)
