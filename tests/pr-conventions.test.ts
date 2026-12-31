import { describe, expect, test } from 'bun:test';
import {
  buildBranchUpToDateCheck,
  buildSignedCommitsCheck,
  type PrCommit,
  validatePrConventions
} from '../src/checks/pr.ts';

const mkCommit = (message: string, sha = '1234567890'): PrCommit => ({
  commit: { message, verification: { verified: true } },
  sha
});

describe('pr conventional-commits validation', () => {
  test('skips all checks by default', () => {
    const res = validatePrConventions(
      {
        branch: 'skip',
        commits: 'skip',
        presets: 'conventional-commits',
        title: 'skip'
      },
      'bad title',
      'bad-branch',
      [mkCommit('wip')]
    );
    expect(res).toHaveLength(0);
  });

  test('validates title, commits, and branch with conventional-commits', () => {
    const ok = validatePrConventions(
      {
        branch: 'check',
        commits: 'check',
        presets: 'conventioal-commits',
        title: 'check'
      },
      'feat(containers): add Sliplane',
      'feat/add-sliplane',
      [
        mkCommit('feat: add Sliplane'),
        mkCommit('Merge branch master into feat')
      ]
    );
    expect(ok).toHaveLength(3);
    expect(ok.every((c) => c.ok)).toBe(true);
  });

  test('rejects invalid title, commit, and branch', () => {
    const bad = validatePrConventions(
      {
        branch: 'check',
        commits: 'check',
        presets: 'conventional-commits',
        title: 'check'
      },
      'Added my cool project',
      'patch-1',
      [mkCommit('update readme')]
    );
    expect(bad).toHaveLength(3);
    expect(bad.every((c) => !c.ok)).toBe(true);
  });

  test('handles require_branch_up_to_date modes (off, warn, fail)', () => {
    expect(buildBranchUpToDateCheck(5, 'master', 'off')).toBeNull();
    const warn = buildBranchUpToDateCheck(5, 'master', 'warn');
    expect(warn?.ok).toBe(true);
    expect(warn?.warn).toBe(true);
    const fail = buildBranchUpToDateCheck(5, 'master', 'fail');
    expect(fail?.ok).toBe(false);
    expect(fail?.warn).toBe(false);
    const fresh = buildBranchUpToDateCheck(0, 'master', 'fail');
    expect(fresh?.ok).toBe(true);
    expect(fresh?.warn).toBe(false);
  });

  test('handles signed_commits modes (off, warn, fail) and drop titles', () => {
    const unsigned: PrCommit[] = [
      {
        commit: { message: 'feat: x', verification: { verified: false } },
        sha: '1'
      }
    ];
    expect(buildSignedCommitsCheck(unsigned, 'off')).toBeNull();
    const warn = buildSignedCommitsCheck(unsigned, 'warn');
    expect(warn?.ok).toBe(true);
    expect(warn?.warn).toBe(true);
    const fail = buildSignedCommitsCheck(unsigned, 'fail');
    expect(fail?.ok).toBe(false);
    expect(fail?.warn).toBe(false);

    const dropTitle = validatePrConventions(
      {
        branch: 'skip',
        commits: 'skip',
        presets: 'conventional-commits',
        title: 'check'
      },
      'drop(vps): remove DeadHost',
      'main',
      []
    );
    expect(dropTitle[0]?.ok).toBe(true);
  });
});
