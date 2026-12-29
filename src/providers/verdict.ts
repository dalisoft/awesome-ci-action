import type { AuditConfig } from '../config/defaults.ts';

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
