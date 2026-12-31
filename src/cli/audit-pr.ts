#!/usr/bin/env bun
import { readFileSync } from 'node:fs';
import { checkAuthorStarredRepo } from '../checks/account.ts';
import { diffChangedEntries, parseReadmeEntries } from '../checks/diff.ts';
import { evaluateVlmChecks } from '../checks/entry.ts';
import { buildLocalIndex } from '../checks/local-index.ts';
import {
  applyStatusBadge,
  extractStatusLegend,
  normalizeSuggestedBadge
} from '../checks/status.ts';
import { loadConfig } from '../config/load.ts';
import { recordPrAudit } from '../db/audits.ts';
import { connectDb } from '../db/client.ts';
import { checkDedup } from '../db/dedup.ts';
import { getPreviousAuditState, postPrReview } from '../github/comments.ts';
import { formatAuditBody } from '../github/format-audit.ts';
import { inspectEntryWithCache } from '../providers/inspect-cached.ts';
import {
  resolveReviewEvent,
  resolveVerdict,
  scoreEntry
} from '../providers/score.ts';
import type { VlmAuditResult } from '../providers/vision.ts';
import { arg, getGhToken, isSkippedAuthor, setOutput } from './env.ts';

const MARKER = '<!-- awesome-audit-report -->';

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
    setOutput('verdict', 'SKIPPED');
    setOutput('safe_to_automerge', 'false');
    return;
  }
  const sql = connectDb();
  const baseMd = readFileSync(arg('base-readme') || 'README.md', 'utf8');
  const diffBaseMd = readFileSync(
    arg('diff-base-readme') || arg('base-readme') || 'README.md',
    'utf8'
  );
  const headMd = readFileSync(arg('head-readme') || 'pr/README.md', 'utf8');
  const statusLegend = extractStatusLegend(baseMd);
  const localIndex = buildLocalIndex(
    parseReadmeEntries(baseMd, cfg.ignored_sections)
  );

  try {
    const { added, updated } = diffChangedEntries(
      diffBaseMd,
      headMd,
      cfg.ignored_sections
    );
    const isUpdate = added.length === 0 && updated.length > 0;
    const entry = added[0] ?? updated[0];
    const totalChanged = added.length + updated.length;
    const hardBlockers: string[] = [];
    const reasons: string[] =
      totalChanged > 1
        ? [`${totalChanged} entries changed — manual review.`]
        : [];

    let alive = false;
    let httpStatus = 0;
    let projectAgeDays: number | null = null;
    let vlm: VlmAuditResult | null = null;
    let fitScore: number | null = null;
    let predictedSection = '';

    const [prev, starred] = await Promise.all([
      getPreviousAuditState(repo, prNumber, token),
      cfg.require_starred
        ? checkAuthorStarredRepo(author, repo, token)
        : undefined
    ]);
    // Only preflight failures are confirmed fixed when product-audit runs.
    const resolvedItems = [...prev.prevFailedChecks];

    if (entry) {
      if (!isUpdate) {
        if (sql) {
          const dup = await checkDedup(sql, repo, entry.urlKey, entry.title);
          if (dup) {
            hardBlockers.push(
              `Duplicate (\`${dup.status}\`): **${dup.title}** (${dup.sourceRef || dup.section}).`
            );
          }
        } else {
          const dup = localIndex.findNearDuplicate(entry);
          if (dup) {
            hardBlockers.push(
              `Duplicate (\`local\`): **${dup.title}** (${dup.section}).`
            );
          }
        }
      }

      const web = await inspectEntryWithCache(
        sql,
        cfg,
        repo,
        entry,
        token,
        author,
        resolvedItems,
        statusLegend
      );
      ({ alive, httpStatus, projectAgeDays, vlm } = web);
      if (!alive) hardBlockers.push(`URL unreachable (HTTP ${httpStatus}).`);
      if (vlm && (!vlm.alive || !vlm.is_real_product)) {
        hardBlockers.push('Visual audit flagged non-product/dead site.');
      }
      reasons.push(...evaluateVlmChecks(cfg, entry, vlm));

      const scored = scoreEntry(entry, vlm, localIndex);
      ({ fitScore, predictedSection } = scored);
      if (scored.sectionNote) reasons.push(scored.sectionNote);
    }

    if (starred === false) {
      reasons.push(
        `We'd love your support! Please star [${repo}](https://github.com/${repo}) so we can continue reviewing and merging this PR.`
      );
    }

    // Notes do not block approval, but they do prevent auto-merge.
    const notes = vlm?.notes ?? [];
    const findings = [...reasons, ...notes];
    const { badge, looksGood, safeToAutoMerge, shadowMode, verdict } =
      resolveVerdict(cfg, {
        addedCount: totalChanged,
        alive,
        fitScore,
        hardBlockers,
        notes,
        reasons
      });
    const reviewEvent = resolveReviewEvent(looksGood, verdict, findings);
    const modelLabels: Record<VlmAuditResult['pricing_model'], string> = {
      free_oss: 'Free OSS',
      freemium: 'Freemium',
      paid_only: 'Paid only',
      unknown: '',
      waitlist: 'Waitlist'
    };
    const modelLabel = vlm ? modelLabels[vlm.pricing_model] : '';
    const freePlan = vlm
      ? `${vlm.has_free_tier ? 'Yes' : 'No'}${modelLabel ? ` (${modelLabel})` : ''}`
      : undefined;

    const rawBadge = !alive ? '⚠️' : vlm?.suggested_status_badge || null;
    const suggestedStatusBadge = normalizeSuggestedBadge(
      rawBadge,
      statusLegend
    );
    const suggestedRow =
      entry && suggestedStatusBadge
        ? applyStatusBadge(entry.rawLine, suggestedStatusBadge)
        : null;

    const body = formatAuditBody({
      alive,
      author,
      badge,
      entry,
      fitScore,
      freePlan,
      hardBlockers,
      httpStatus,
      marker: MARKER,
      notes,
      onBehalfOf: cfg.reviewer.on_behalf_of,
      onBehalfOfUrl: cfg.reviewer.url,
      openSource: vlm?.is_open_source,
      payload: {
        fit_score: fitScore,
        predicted_section: predictedSection,
        reasons: [...hardBlockers, ...reasons],
        reviewer: { email: cfg.reviewer.email, name: cfg.reviewer.name },
        shadow_mode: shadowMode,
        suggested_status_badge: suggestedStatusBadge,
        verdict
      },
      predictedSection,
      pricingFound: vlm?.has_public_pricing,
      reasons,
      reviewComment: vlm?.review_comment,
      reviewEvent,
      safeToAutoMerge,
      shadowMode,
      starred,
      suggestedRow,
      suggestedStatusBadge,
      vlmSummary: vlm?.summary
    });

    const posted = await postPrReview(
      repo,
      prNumber,
      commitSha,
      reviewEvent,
      MARKER,
      body,
      token
    );
    if (sql) {
      await recordPrAudit(sql, {
        accountAgeDays: null,
        author,
        authorStarred: starred ?? null,
        autoMerged: safeToAutoMerge,
        commitSha,
        decisionScore: null,
        embedScore: null,
        fitScore,
        predictedSection,
        prNumber,
        projectAgeDays,
        reasons: [...hardBlockers, ...findings],
        repo,
        shadowMode,
        targetSection: entry?.section || '',
        url: entry?.url || '',
        urlKey: entry?.urlKey || '',
        verdict,
        vlmJson: vlm as unknown as Record<string, unknown> | null
      });
    }

    if (!posted && reviewEvent === 'REQUEST_CHANGES') {
      throw new Error('Could not post the REQUEST_CHANGES review');
    }
    setOutput('verdict', verdict);
    setOutput('safe_to_automerge', String(safeToAutoMerge));
    setOutput('fit_score', String(fitScore ?? 0));
  } finally {
    localIndex.close();
    if (sql) await sql.close();
  }
}

await main();
