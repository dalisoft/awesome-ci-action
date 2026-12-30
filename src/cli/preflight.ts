#!/usr/bin/env bun
import { readFileSync } from 'node:fs';
import { checkAccountAge, checkAuthorStarredRepo } from '../checks/account.ts';
import { diffChangedEntries, parseReadmeEntries } from '../checks/diff.ts';
import { runEntryChecks } from '../checks/entry.ts';
import {
  type CheckItem,
  checkBranchUpToDate,
  type PrCommit,
  validatePrConventions
} from '../checks/pr.ts';
import { loadConfig } from '../config/load.ts';
import { ghApi } from '../github/api.ts';
import { closePr, postRequestChanges } from '../github/comments.ts';
import { formatPreflightBody } from '../github/format.ts';
import { arg, getGhToken, isSkippedAuthor, setOutput } from './env.ts';

const MARKER = '<!-- awesome-audit-preflight -->';

async function main() {
  const repo = arg('repo') || process.env.GITHUB_REPOSITORY || '';
  const prNumber = Number(arg('pr') || process.env.PR_NUMBER || 0);
  const commitSha = arg('sha') || process.env.PR_HEAD_SHA || '';
  const author = arg('author') || process.env.PR_AUTHOR || '';
  const token = getGhToken();
  if (!repo || !prNumber || !author || !token) {
    throw new Error('Missing repo/pr/author/token');
  }

  const cfg = loadConfig(arg('config') || '.github/awesome-audit.yml');
  if (isSkippedAuthor(author, cfg.authorized_access)) {
    setOutput('passed', 'skipped');
    return;
  }
  const lint = process.env.LINT_RESULT || 'success';
  const checks: CheckItem[] = [
    {
      detail: lint === 'success' ? 'Passed' : `Failed (\`${lint}\`)`,
      fixHint: 'Run `rumdl fmt` locally according to `.rumdl.toml`.',
      id: 'lint',
      label: 'Markdown Lint (`rumdl`)',
      ok: lint === 'success'
    }
  ];

  const needCommits = cfg.signed_commits || cfg.pr.commits === 'check';
  const baseRef = arg('base-ref') || process.env.PR_BASE_REF || '';
  const [commits, prFiles, acct, starred, branchCheck] = await Promise.all([
    needCommits
      ? ghApi<PrCommit[]>(
          `repos/${repo}/pulls/${prNumber}/commits?per_page=100`,
          token
        )
      : Promise.resolve([]),
    ghApi<Array<{ filename: string }>>(
      `repos/${repo}/pulls/${prNumber}/files?per_page=100`,
      token
    ),
    checkAccountAge(author, token),
    checkAuthorStarredRepo(author, repo, token),
    checkBranchUpToDate(
      repo,
      baseRef,
      commitSha,
      cfg.require_branch_up_to_date,
      token
    )
  ]);

  if (cfg.signed_commits) {
    const bad = commits.filter((c) => !c.commit.verification?.verified);
    checks.push({
      detail:
        bad.length === 0
          ? `All ${commits.length} verified`
          : `${bad.length} unsigned commit(s)`,
      fixHint: 'Sign commits with GPG/SSH (`git commit -S`) and force-push.',
      id: 'signed_commits',
      label: 'Signed Commits',
      ok: bad.length === 0
    });
  }

  checks.push(
    ...validatePrConventions(
      cfg.pr,
      arg('title') || process.env.PR_TITLE || '',
      arg('branch') || process.env.PR_HEAD_REF || '',
      commits
    )
  );

  if (branchCheck) checks.push(branchCheck);

  const badFiles = prFiles.filter(
    (f) => !cfg.allowed_files.includes(f.filename)
  );
  checks.push({
    detail:
      badFiles.length === 0
        ? `Only ${prFiles.map((f) => `\`${f.filename}\``).join(', ')}`
        : `Disallowed: ${badFiles.map((f) => `\`${f.filename}\``).join(', ')}`,
    fixHint: `Only edit ${cfg.allowed_files.map((f) => `\`${f}\``).join(', ')}.`,
    id: 'allowed_files',
    label: 'Allowed Files',
    ok: badFiles.length === 0
  });

  checks.push({
    detail: `\`@${author}\` is **${acct.accountAgeDays}d** old`,
    fixHint: `Account must be ≥ ${cfg.minimum_account_age} days old.`,
    id: 'account_age',
    label: `Account Age (≥ ${cfg.minimum_account_age}d)`,
    ok: acct.accountAgeDays >= cfg.minimum_account_age
  });

  if (cfg.require_starred) {
    checks.push({
      detail: starred ? 'Starred ⭐' : 'Not starred yet',
      fixHint: `We'd love your support! Please star [${repo}](https://github.com/${repo}) so we can continue reviewing and merging this PR, then re-run the check.`,
      id: 'starred_repo',
      label: `Starred \`${repo}\``,
      ok: starred
    });
  }

  const baseMd = readFileSync(arg('base-readme') || 'README.md', 'utf8');
  const headMd = readFileSync(arg('head-readme') || 'pr/README.md', 'utf8');
  const baseEntries = parseReadmeEntries(baseMd, cfg.ignored_sections);
  const { added, updated } = diffChangedEntries(
    baseMd,
    headMd,
    cfg.ignored_sections
  );
  const target = added[0] ?? updated[0];
  checks.push({
    detail:
      added.length > 0
        ? `Found ${added.length} new entry/entries`
        : updated.length > 0
          ? `Updated ${updated.length} existing entry/entries (\`${updated[0].title}\`)`
          : 'No added or updated README entry found',
    fixHint: 'Add or update a valid Markdown link/table row in `README.md`.',
    id: 'entry_parsed',
    label: 'Valid README Entry',
    ok: Boolean(target)
  });

  if (target) {
    checks.push(
      ...(await runEntryChecks(
        target,
        baseEntries,
        cfg,
        token,
        added.length === 0
      ))
    );
  }

  const passed = checks.every((c) => c.ok);
  setOutput('passed', String(passed));
  if (!passed) {
    const closeReason = checks.find((c) => !c.ok && c.closeReason)?.closeReason;
    const body = formatPreflightBody(MARKER, checks, {
      author,
      closeReason,
      onBehalfOf: cfg.reviewer.on_behalf_of,
      onBehalfOfUrl: cfg.reviewer.url
    });
    const posted = await postRequestChanges(
      repo,
      prNumber,
      commitSha,
      MARKER,
      body,
      token
    );
    if (closeReason) await closePr(repo, prNumber, token);
    // The review blocks the merge, so CI only fails when it could not be posted.
    if (!posted) throw new Error('Could not post the REQUEST_CHANGES review');
    console.log('[preflight] Changes requested.');
    return;
  }
  console.log(`[preflight] All ${checks.length} checks passed.`);
}

await main();
