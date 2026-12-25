import type { PrValidationConfig } from '../config/defaults.ts';

export interface CheckItem {
  detail: string;
  fixHint?: string;
  id: string;
  label: string;
  ok: boolean;
}

export interface PrCommit {
  commit: { message: string; verification?: { verified?: boolean } };
  sha: string;
}

const MSG_RE =
  /^(feat|fix|docs|style|refactor|perf|test|build|ci|chore|revert)(\([a-z0-9._/-]+\))?!?: .{3,100}$/;
const BRANCH_RE =
  /^(feat|fix|docs|style|refactor|perf|test|build|ci|chore|revert|add|update)\/[a-z0-9][a-z0-9._-]{1,62}$/;

const isConventional = (preset: string): boolean => {
  const p = preset.toLowerCase().trim();
  return (
    p === 'conventional-commits' ||
    p === 'conventioal-commits' ||
    p === 'conventional'
  );
};

export function validatePrConventions(
  prCfg: PrValidationConfig,
  title: string,
  branch: string,
  commits: PrCommit[]
): CheckItem[] {
  if (!isConventional(prCfg.presets)) return [];
  const out: CheckItem[] = [];

  if (prCfg.title === 'check') {
    const ok = MSG_RE.test(title.trim());
    out.push({
      detail: ok
        ? `\`${title.trim()}\``
        : `Invalid title: \`${title.trim() || '(empty)'}\``,
      fixHint: 'Use Conventional Commits format, e.g. `feat: add Sliplane`.',
      id: 'pr_title',
      label: `PR Title (\`${prCfg.presets}\`)`,
      ok
    });
  }

  if (prCfg.commits === 'check') {
    const bad = commits.filter((c) => {
      const subject = (c.commit.message || '').split(/\r?\n/)[0].trim();
      return (
        !/^Merge (branch|pull request|remote-tracking)/i.test(subject) &&
        !MSG_RE.test(subject)
      );
    });
    out.push({
      detail:
        bad.length === 0
          ? `All ${commits.length} commit(s) follow Conventional Commits`
          : `${bad.length} invalid commit(s): ${bad
              .slice(0, 3)
              .map((c) => `\`${c.sha.slice(0, 7)}\``)
              .join(', ')}`,
      fixHint:
        'Amend/squash commits to Conventional Commits (`feat: add Project`).',
      id: 'pr_commits',
      label: `Commit Messages (\`${prCfg.presets}\`)`,
      ok: bad.length === 0
    });
  }

  if (prCfg.branch === 'check') {
    const ok = BRANCH_RE.test(branch.trim());
    out.push({
      detail: ok
        ? `\`${branch.trim()}\``
        : `Invalid branch: \`${branch.trim() || '(empty)'}\``,
      fixHint: 'Use a conventional branch name like `feat/add-project`.',
      id: 'pr_branch',
      label: `Branch Name (\`${prCfg.presets}\`)`,
      ok
    });
  }

  return out;
}
