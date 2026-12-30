import { formatOnBehalfOfNote } from './format.ts';

export interface AuditReportInput {
  alive: boolean;
  author?: string;
  badge: string;
  entry?: { section: string; title: string; url: string };
  fitScore: number | null;
  hardBlockers: string[];
  httpStatus: number;
  looksGood?: boolean;
  marker: string;
  notes?: string[];
  onBehalfOf?: string;
  onBehalfOfUrl?: string;
  payload: Record<string, unknown>;
  predictedSection: string;
  reasons: string[];
  reviewComment?: string;
  safeToAutoMerge: boolean;
  starred?: boolean;
  suggestedRow?: string | null;
  suggestedStatusBadge?: string | null;
  vlmSummary?: string;
  vlmLine?: string;
}

function bullets(title: string, icon: string, items?: string[]): string {
  if (!items?.length) return '';
  return `**${title}:**\n\n${items.map((x) => `- ${icon} ${x}`).join('\n')}`;
}

export function formatAuditBody(input: AuditReportInput): string {
  const { entry, fitScore } = input;
  const sectionMatches =
    entry?.section.toLowerCase() === input.predictedSection.toLowerCase();
  const table = [
    '| Check | Result |',
    '|---|---|',
    `| Site status | ${input.alive ? '✅ Alive' : '❌ Unreachable'} (HTTP ${input.httpStatus}) |`,
    input.starred == null
      ? ''
      : `| Starred | ${input.starred ? `✅ @${input.author} starred this repo` : `⚠️ @${input.author} has not starred this repo`} |`,
    input.vlmLine ? `| Product | ${input.vlmLine} |` : '',
    `| Fit score | **${fitScore != null ? `${(fitScore * 100).toFixed(1)}%` : 'n/a'}** |`,
    input.suggestedStatusBadge
      ? `| Suggested status | ${input.suggestedStatusBadge} |`
      : '',
    entry && input.predictedSection
      ? `| Section | ${sectionMatches ? `✅ ${entry.section}` : `Submitted: ${entry.section} · Suggested: ${input.predictedSection}`} |`
      : ''
  ];
  // Blank lines between blocks are required, or GFM merges them into the table.
  const details = [
    entry
      ? `**Submission:** [${entry.title}](${entry.url}) → \`${entry.section || '(none)'}\``
      : '**Submission:** _(none parsed)_',
    table.filter(Boolean).join('\n'),
    bullets('Blockers', '❌', input.hardBlockers),
    bullets('Needs attention', '⚠️', input.reasons),
    bullets('Notes', 'ℹ️', input.notes),
    input.vlmSummary ? `> ${input.vlmSummary}` : '',
    input.safeToAutoMerge
      ? '_Approved. All gates passed, auto-merging._'
      : input.looksGood
        ? '_Looks good. Waiting for maintainer approval._'
        : '_Waiting for maintainer review._'
  ]
    .filter(Boolean)
    .join('\n\n');

  return [
    input.marker,
    ...formatOnBehalfOfNote(input.onBehalfOf, input.onBehalfOfUrl),
    ...(input.reviewComment ? [input.reviewComment.trim(), ''] : []),
    ...(input.suggestedRow
      ? [
          `**Suggested status badge (${input.suggestedStatusBadge}):**`,
          '```markdown',
          input.suggestedRow,
          '```',
          ''
        ]
      : []),
    `<details><summary>🤖 Audit details — ${input.badge}</summary>\n\n${details}\n\n</details>`,
    `<!-- awesome-audit:${JSON.stringify(input.payload)} -->`
  ].join('\n');
}
