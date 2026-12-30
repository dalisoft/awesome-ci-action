import type { AuditConfig } from '../config/defaults.ts';

export function resolveVerdict(
  cfg: AuditConfig,
  opts: {
    addedCount: number;
    alive: boolean;
    fitScore: number | null;
    hardBlockers: string[];
    notes?: string[];
    reasons: string[];
  }
): {
  badge: string;
  looksGood: boolean;
  safeToAutoMerge: boolean;
  shadowMode: boolean;
  verdict: 'AUTO_MERGE' | 'NEEDS_REVIEW' | 'REJECT';
} {
  const rejected =
    opts.hardBlockers.length > 0 ||
    (opts.fitScore != null && opts.fitScore < cfg.reject_max_score);
  const looksGood =
    !rejected &&
    opts.reasons.length === 0 &&
    opts.addedCount === 1 &&
    opts.fitScore != null &&
    opts.fitScore >= cfg.auto_merge_min_score &&
    opts.alive;
  // Notes keep the "looks good" badge but still require a maintainer.
  const verdict = rejected
    ? 'REJECT'
    : looksGood && !opts.notes?.length
      ? 'AUTO_MERGE'
      : 'NEEDS_REVIEW';
  const shadowMode = !cfg.auto_merge;
  const safeToAutoMerge = !shadowMode && verdict === 'AUTO_MERGE';
  const badge = rejected
    ? '🔴 LIKELY REJECT'
    : safeToAutoMerge
      ? '🟢 Approved'
      : looksGood
        ? '🟢 Looks good'
        : '🟡 NEEDS REVIEW';
  return { badge, looksGood, safeToAutoMerge, shadowMode, verdict };
}
