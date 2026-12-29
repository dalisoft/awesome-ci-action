#!/usr/bin/env bun
import { readFileSync } from 'node:fs';
import { diffAddedEntries, parseReadmeEntries } from '../checks/diff.ts';
import { evaluateVlmChecks } from '../checks/entry.ts';
import { buildLocalIndex } from '../checks/local-index.ts';
import { loadConfig } from '../config/load.ts';
import { recordPrAudit } from '../db/audits.ts';
import { connectDb } from '../db/client.ts';
import { checkDedup } from '../db/dedup.ts';
import { getPreviousAuditState, postPrReview } from '../github/comments.ts';
import { formatAuditBody } from '../github/format.ts';
import { inspectEntryWithCache } from '../providers/inspect-cached.ts';
import { resolveVerdict, scoreEntry } from '../providers/score.ts';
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
  const headMd = readFileSync(arg('head-readme') || 'pr/README.md', 'utf8');
  const localIndex = buildLocalIndex(
    parseReadmeEntries(baseMd, cfg.ignored_sections)
  );

  try {
    const added = diffAddedEntries(baseMd, headMd, cfg.ignored_sections);
    const entry = added[0];
    const hardBlockers: string[] = [];
    const reasons: string[] =
      added.length > 1
        ? [`${added.length} entries added — manual review.`]
        : [];

    let alive = false;
    let httpStatus = 0;
    let projectAgeDays: number | null = null;
    let vlm: VlmAuditResult | null = null;
    let embedScore: number | null = null;
    let decisionScore: number | null = null;
    let fitScore: number | null = null;
    let predictedSection = '';

    const prev = await getPreviousAuditState(repo, prNumber, token);
    const resolvedItems = [...prev.prevFailedChecks, ...prev.prevReasons];

    if (entry) {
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

      const web = await inspectEntryWithCache(
        sql,
        cfg,
        repo,
        entry,
        token,
        author,
        resolvedItems
      );
      ({ alive, httpStatus, projectAgeDays, vlm } = web);
      if (!alive) hardBlockers.push(`URL unreachable (HTTP ${httpStatus}).`);
      if (vlm && (!vlm.alive || !vlm.is_real_product)) {
        hardBlockers.push('Visual audit flagged non-product/dead site.');
      }
      reasons.push(...evaluateVlmChecks(cfg, entry, vlm));

      const scored = await scoreEntry(
        sql,
        cfg,
        repo,
        entry,
        web.mainMd,
        vlm,
        localIndex
      );
      ({ decisionScore, embedScore, fitScore, predictedSection } = scored);
      if (scored.sectionNote) reasons.push(scored.sectionNote);
    }

    const { badge, safeToAutoMerge, shadowMode, verdict } = resolveVerdict(
      cfg,
      { addedCount: added.length, alive, fitScore, hardBlockers, reasons }
    );
    const vlmLine = vlm
      ? `\`${vlm.pricing_model}\` · freeTier=${vlm.has_free_tier} · OSS=${vlm.is_open_source} · UI=\`${vlm.ui_quality}\``
      : undefined;

    const body = formatAuditBody({
      alive,
      badge,
      decisionScore,
      embedScore,
      entry,
      fitScore,
      hardBlockers,
      httpStatus,
      marker: MARKER,
      onBehalfOf: cfg.reviewer.on_behalf_of,
      payload: {
        decision_score: decisionScore,
        embed_score: embedScore,
        fit_score: fitScore,
        predicted_section: predictedSection,
        reasons: [...hardBlockers, ...reasons],
        reviewer: { email: cfg.reviewer.email, name: cfg.reviewer.name },
        shadow_mode: shadowMode,
        verdict
      },
      predictedSection,
      reasons,
      reviewComment: vlm?.review_comment,
      safeToAutoMerge,
      shadowMode,
      vlmLine,
      vlmSummary: vlm?.summary
    });

    const reviewEvent =
      verdict === 'AUTO_MERGE'
        ? 'APPROVE'
        : verdict === 'REJECT' || reasons.length > 0
          ? 'REQUEST_CHANGES'
          : 'COMMENT';
    await postPrReview(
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
        authorStarred: true,
        autoMerged: safeToAutoMerge,
        commitSha,
        decisionScore,
        embedScore,
        fitScore,
        predictedSection,
        prNumber,
        projectAgeDays,
        reasons: [...hardBlockers, ...reasons],
        repo,
        shadowMode,
        targetSection: entry?.section || '',
        url: entry?.url || '',
        urlKey: entry?.urlKey || '',
        verdict,
        vlmJson: vlm as unknown as Record<string, unknown> | null
      });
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
