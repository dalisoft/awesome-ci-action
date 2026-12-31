import type { ReviewEvent } from './comments.ts';
import { formatOnBehalfOfNote } from './format.ts';

export interface AuditReportInput {
  alive: boolean;
  author?: string;
  badge: string;
  entry?: { section: string; title: string; url: string };
  fitScore: number | null;
  freePlan?: string;
  hardBlockers: string[];
  httpStatus: number;
  marker: string;
  notes?: string[];
  onBehalfOf?: string;
  onBehalfOfUrl?: string;
  openSource?: boolean;
  payload: Record<string, unknown>;
  predictedSection: string;
  pricingFound?: boolean;
  reasons: string[];
  reviewComment?: string;
  reviewEvent: ReviewEvent;
  safeToAutoMerge: boolean;
  shadowMode: boolean;
  starred?: boolean;
  suggestedRow?: string | null;
  suggestedStatusBadge?: string | null;
  vlmSummary?: string;
}

function bullets(title: string, icon: string, items?: string[]): string {
  if (!items?.length) return '';
  return `**${title}:**\n\n${items.map((x) => `- ${icon} ${x}`).join('\n')}`;
}

function statusLine(input: AuditReportInput): string {
  if (input.safeToAutoMerge) {
    return '_Approved. All gates passed, auto-merging._';
  }
  if (input.reviewEvent === 'APPROVE') {
    return '_Looks good. A maintainer will merge this PR._';
  }
  if (input.reviewEvent === 'COMMENT') {
    return '_Waiting for maintainer review._';
  }
  return input.shadowMode
    ? '_Review-only mode. See requested changes above._'
    : '_See requested changes above._';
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
    input.freePlan ? `| Free plan | ${input.freePlan} |` : '',
    input.openSource == null
      ? ''
      : `| Open Source | ${input.openSource ? 'Yes' : 'No'} |`,
    input.pricingFound == null
      ? ''
      : `| Pricing | ${input.pricingFound ? 'Found' : 'Not found'} |`,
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
    input.vlmSummary ? `> ${input.vlmSummary}` : ''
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
    '',
    statusLine(input),
    `<!-- awesome-audit:${JSON.stringify(input.payload)} -->`
  ].join('\n');
}
