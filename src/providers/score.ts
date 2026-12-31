import type { ParsedEntry } from '../checks/diff.ts';
import type { LocalIndex } from '../checks/local-index.ts';
import type { VlmAuditResult } from './vision.ts';

export { resolveReviewEvent, resolveVerdict } from './verdict.ts';

export interface ScoreOutcome {
  fitScore: number | null;
  predictedSection: string;
  sectionNote?: string;
}

export function scoreEntry(
  entry: ParsedEntry,
  vlm: VlmAuditResult | null,
  localIndex: LocalIndex | null = null
): ScoreOutcome {
  const fitScore =
    typeof vlm?.fit_score === 'number'
      ? Math.max(0, Math.min(1, Number(vlm.fit_score.toFixed(4))))
      : null;

  let predictedSection = '';
  let sectionNote: string | undefined;

  if (localIndex) {
    const sec = localIndex.predictSection(
      `${entry.title} ${entry.description} ${vlm?.summary || ''}`,
      entry.section
    );
    if (sec) {
      const diff =
        sec.targetSim == null || sec.predictedSim - sec.targetSim > 0.12;
      const confidentMismatch =
        sec.predictedSection.toLowerCase() !== entry.section.toLowerCase() &&
        diff;
      predictedSection = confidentMismatch
        ? sec.predictedSection
        : entry.section || sec.predictedSection;
      if (confidentMismatch) {
        sectionNote = `Section mismatch: submitted \`${entry.section}\`, suggested \`${predictedSection}\`.`;
      }
    }
  }

  return { fitScore, predictedSection, sectionNote };
}
