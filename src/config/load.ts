import { existsSync, readFileSync } from 'node:fs';
import {
  type AuditConfig,
  type BranchUpToDateMode,
  DEFAULT_CONFIG,
  type PrValidationConfig,
  type ReviewerConfig
} from './defaults.ts';

function parseYamlObj<T>(raw?: string): Partial<T> | undefined {
  if (!raw?.trim()) return undefined;
  try {
    const parsed = Bun.YAML.parse(raw);
    return parsed && typeof parsed === 'object'
      ? (parsed as Partial<T>)
      : undefined;
  } catch {
    return undefined;
  }
}

const envNum = (k: string): number | undefined => {
  const n = Number(process.env[k]);
  return process.env[k] && Number.isFinite(n) ? n : undefined;
};

const envBool = (k: string): boolean | undefined => {
  const v = process.env[k]?.toLowerCase();
  return v === 'true' || v === '1'
    ? true
    : v === 'false' || v === '0'
      ? false
      : undefined;
};

const parseUpToDateMode = (v: unknown): BranchUpToDateMode | undefined => {
  if (v === true) return 'fail';
  if (v === false) return 'off';
  const s = typeof v === 'string' ? v.toLowerCase().trim() : '';
  if (s === 'fail' || s === 'off' || s === 'warn') return s;
  return s === 'true' || s === '1'
    ? 'fail'
    : s === 'false' || s === '0'
      ? 'off'
      : undefined;
};

const envList = (k: string): string[] | undefined => {
  const raw = process.env[k]?.trim();
  if (!raw) return undefined;
  return raw
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean);
};

export function loadConfig(configPath?: string): AuditConfig {
  const file =
    configPath && existsSync(configPath)
      ? parseYamlObj<AuditConfig>(readFileSync(configPath, 'utf8')) || {}
      : {};
  const rev = parseYamlObj<ReviewerConfig>(process.env.INPUT_REVIEWER);
  const pr = parseYamlObj<PrValidationConfig>(process.env.INPUT_PR);

  return {
    ...DEFAULT_CONFIG,
    ...file,
    authorized_access:
      envList('INPUT_AUTHORIZED_ACCESS') ??
      file.authorized_access ??
      DEFAULT_CONFIG.authorized_access,
    auto_close_project_age:
      envNum('INPUT_AUTO_CLOSE_PROJECT_AGE') ??
      file.auto_close_project_age ??
      DEFAULT_CONFIG.auto_close_project_age,
    auto_merge: process.env.UNSAFE_ALLOW_AUTO_MERGE === '1',
    auto_merge_min_score:
      envNum('INPUT_AUTO_MERGE_MIN_SCORE') ??
      file.auto_merge_min_score ??
      DEFAULT_CONFIG.auto_merge_min_score,
    blocked_hosts: file.blocked_hosts ?? DEFAULT_CONFIG.blocked_hosts,
    checks: { ...DEFAULT_CONFIG.checks, ...(file.checks || {}) },
    criteria: { ...DEFAULT_CONFIG.criteria, ...(file.criteria || {}) },
    ignored_sections: file.ignored_sections ?? DEFAULT_CONFIG.ignored_sections,
    minimum_account_age:
      envNum('INPUT_MINIMUM_ACCOUNT_AGE') ??
      file.minimum_account_age ??
      DEFAULT_CONFIG.minimum_account_age,
    minimum_github_stars:
      envNum('INPUT_MINIMUM_GITHUB_STARS') ??
      file.minimum_github_stars ??
      DEFAULT_CONFIG.minimum_github_stars,
    minimum_project_age:
      envNum('INPUT_MINIMUM_PROJECT_AGE') ??
      file.minimum_project_age ??
      DEFAULT_CONFIG.minimum_project_age,
    models: {
      ...DEFAULT_CONFIG.models,
      ...(file.models || {}),
      vision:
        process.env.INPUT_VISION_MODEL ||
        file.models?.vision ||
        DEFAULT_CONFIG.models.vision,
      vision_reasoning_effort:
        (process.env.INPUT_VISION_REASONING_EFFORT as
          | 'high'
          | 'low'
          | 'medium'
          | undefined) ||
        file.models?.vision_reasoning_effort ||
        DEFAULT_CONFIG.models.vision_reasoning_effort
    },
    pr: { ...DEFAULT_CONFIG.pr, ...(file.pr || {}), ...(pr || {}) },
    reject_max_score:
      envNum('INPUT_REJECT_MAX_SCORE') ??
      file.reject_max_score ??
      DEFAULT_CONFIG.reject_max_score,
    require_branch_up_to_date:
      parseUpToDateMode(process.env.INPUT_REQUIRE_BRANCH_UP_TO_DATE) ??
      parseUpToDateMode(file.require_branch_up_to_date) ??
      DEFAULT_CONFIG.require_branch_up_to_date,
    require_starred:
      envBool('INPUT_REQUIRE_STARRED') ??
      file.require_starred ??
      DEFAULT_CONFIG.require_starred,
    reviewer: {
      ...DEFAULT_CONFIG.reviewer,
      ...(file.reviewer || {}),
      ...(rev || {})
    },
    signed_commits:
      parseUpToDateMode(process.env.INPUT_SIGNED_COMMITS) ??
      parseUpToDateMode(file.signed_commits) ??
      DEFAULT_CONFIG.signed_commits
  };
}
