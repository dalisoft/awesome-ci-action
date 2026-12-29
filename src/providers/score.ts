import type { ParsedEntry } from '../checks/diff.ts';
import type { LocalIndex } from '../checks/local-index.ts';
import type { AuditConfig } from '../config/defaults.ts';
import type { DbClient } from '../db/client.ts';
import { matchSectionAndFit } from '../db/vectors.ts';
import { decisionFitScore, secondaryDecisionFitScore } from './decision.ts';
import { embedTexts } from './embed.ts';
import type { VlmAuditResult } from './vision.ts';

export interface ScoreOutcome {
  decisionScore: number | null;
  embedScore: number | null;
  fitScore: number | null;
  predictedSection: string;
  secondaryDecisionScore?: number | null;
  sectionNote?: string;
}

export function blendFitScore(
  embed: number | null,
  primary: number | null,
  secondary: number | null,
  vlmFit: number | null = null,
  embedWeight = 0.2
): number | null {
  const decision =
    primary != null && secondary != null
      ? 0.6 * primary + 0.4 * secondary
      : (primary ?? secondary);
  const judge =
    decision != null && vlmFit != null
      ? 0.6 * decision + 0.4 * vlmFit
      : (decision ?? vlmFit);
  const w = Math.max(0, Math.min(1, embedWeight));
  if (embed != null && judge != null && w > 0) {
    return Number((w * embed + (1 - w) * judge).toFixed(4));
  }
  const res = judge ?? embed;
  return res != null ? Number(res.toFixed(4)) : null;
}

export async function scoreEntry(
  sql: DbClient | null,
  cfg: AuditConfig,
  repo: string,
  entry: ParsedEntry,
  mainMd: string,
  vlm: VlmAuditResult | null,
  localIndex: LocalIndex | null = null
): Promise<ScoreOutcome> {
  if (!process.env.LLM_BASE_URL || !process.env.LLM_API_KEY) {
    return {
      decisionScore: null,
      embedScore: null,
      fitScore: null,
      predictedSection: ''
    };
  }

  const text = [
    `Title: ${entry.title}`,
    `URL: ${entry.url}`,
    `Section: ${entry.section}`,
    `Description: ${entry.description}`,
    vlm?.summary ? `Summary: ${vlm.summary}` : '',
    mainMd ? `Homepage: ${mainMd.slice(0, 500)}` : ''
  ]
    .filter(Boolean)
    .join('\n');

  const useRemoteEmbed = Boolean(sql) && cfg.checks.embed_weight > 0;
  const useDecision = Boolean(cfg.models.decision.trim());
  const [vecs, decisionScore, secondaryDecisionScore] = await Promise.all([
    useRemoteEmbed
      ? embedTexts([text], cfg.models.embed, 'document').catch(() => null)
      : Promise.resolve(null),
    useDecision
      ? decisionFitScore(cfg, repo, text).catch(() => null)
      : Promise.resolve(null),
    secondaryDecisionFitScore(cfg, repo, text).catch(() => null)
  ]);

  let embedScore: number | null = null;
  let predictedSection = '';
  let sectionNote: string | undefined;

  if (useRemoteEmbed && sql && vecs?.[0]) {
    const sec = await matchSectionAndFit(sql, repo, entry.section, vecs[0]);
    if (sec) {
      embedScore = sec.embedFitScore;
      predictedSection = sec.predictedSection;
      const diff =
        sec.targetSim == null || sec.predictedSim - sec.targetSim > 0.06;
      if (
        predictedSection.toLowerCase() !== entry.section.toLowerCase() &&
        diff
      ) {
        sectionNote = `Section mismatch: submitted \`${entry.section}\`, suggested \`${predictedSection}\`.`;
      }
    }
  } else if (localIndex) {
    const sec = localIndex.predictSection(
      `${entry.title} ${entry.description} ${vlm?.summary || ''}`,
      entry.section
    );
    if (sec) {
      predictedSection = sec.predictedSection;
      const diff =
        sec.targetSim == null || sec.predictedSim - sec.targetSim > 0.12;
      if (
        predictedSection.toLowerCase() !== entry.section.toLowerCase() &&
        diff
      ) {
        sectionNote = `Section mismatch: submitted \`${entry.section}\`, suggested \`${predictedSection}\`.`;
      }
    }
  }

  const fitScore = blendFitScore(
    embedScore,
    decisionScore,
    secondaryDecisionScore,
    vlm?.fit_score ?? null,
    cfg.checks.embed_weight
  );

  return {
    decisionScore,
    embedScore,
    fitScore,
    predictedSection,
    secondaryDecisionScore,
    sectionNote
  };
}

export function resolveVerdict(
  cfg: AuditConfig,
  opts: {
    addedCount: number;
    alive: boolean;
    fitScore: number | null;
    hardBlockers: string[];
    reasons: string[];
  }
): {
  badge: string;
  safeToAutoMerge: boolean;
  shadowMode: boolean;
  verdict: 'AUTO_MERGE' | 'NEEDS_REVIEW' | 'REJECT';
} {
  const verdict =
    opts.hardBlockers.length > 0 ||
    (opts.fitScore != null && opts.fitScore < cfg.reject_max_score)
      ? 'REJECT'
      : opts.reasons.length === 0 &&
          opts.addedCount === 1 &&
          opts.fitScore != null &&
          opts.fitScore >= cfg.auto_merge_min_score &&
          opts.alive
        ? 'AUTO_MERGE'
        : 'NEEDS_REVIEW';
  const shadowMode = !cfg.auto_merge;
  const safeToAutoMerge = !shadowMode && verdict === 'AUTO_MERGE';
  const badge =
    verdict === 'AUTO_MERGE'
      ? shadowMode
        ? '🟢 WOULD AUTO-MERGE (shadow)'
        : '🟢 AUTO-MERGE'
      : verdict === 'REJECT'
        ? '🔴 LIKELY REJECT'
        : '🟡 NEEDS REVIEW';
  return { badge, safeToAutoMerge, shadowMode, verdict };
}
