import type { AuditConfig } from '../config/defaults.ts';
import type { ReviewEvent } from '../github/comments.ts';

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
  // Notes still allow approval, but a maintainer has to merge.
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

/** Approving never merges: only `safeToAutoMerge` does. */
export function resolveReviewEvent(
  looksGood: boolean,
  verdict: 'AUTO_MERGE' | 'NEEDS_REVIEW' | 'REJECT',
  findings: string[]
): ReviewEvent {
  if (looksGood) return 'APPROVE';
  return verdict === 'REJECT' || findings.length > 0
    ? 'REQUEST_CHANGES'
    : 'COMMENT';
}
