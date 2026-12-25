import type { ParsedEntry } from '../checks/diff.ts';
import type { AuditConfig } from '../config/defaults.ts';
import type { DbClient } from '../db/client.ts';
import { matchSectionAndFit } from '../db/vectors.ts';
import { decisionFitScore } from './decision.ts';
import { embedTexts } from './embed.ts';
import type { VlmAuditResult } from './vision.ts';

export interface ScoreOutcome {
  decisionScore: number | null;
  embedScore: number | null;
  fitScore: number | null;
  predictedSection: string;
  sectionNote?: string;
}

export async function scoreEntry(
  sql: DbClient | null,
  cfg: AuditConfig,
  repo: string,
  entry: ParsedEntry,
  mainMd: string,
  vlm: VlmAuditResult | null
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

  const [vecs, decisionScore] = await Promise.all([
    sql
      ? embedTexts([text], cfg.models.embed, 'query').catch(() => null)
      : Promise.resolve(null),
    decisionFitScore(cfg, repo, text).catch(() => null)
  ]);

  let embedScore: number | null = null;
  let predictedSection = '';
  let sectionNote: string | undefined;

  if (sql && vecs?.[0]) {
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
  }

  const fitScore =
    embedScore != null && decisionScore != null
      ? Number((0.5 * embedScore + 0.5 * decisionScore).toFixed(4))
      : (decisionScore ?? embedScore);

  return {
    decisionScore,
    embedScore,
    fitScore,
    predictedSection,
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
