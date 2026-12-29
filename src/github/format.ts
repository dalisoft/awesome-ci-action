import type { CheckItem } from '../checks/pr.ts';

function formatOnBehalfOfNote(
  onBehalfOf?: string,
  onBehalfOfUrl?: string
): string[] {
  if (!onBehalfOf) return [];
  const label = onBehalfOfUrl
    ? `[**${onBehalfOf}**](${onBehalfOfUrl})`
    : `**${onBehalfOf}**`;
  return ['> [!NOTE]', `> This review was made on behalf of ${label}.`, ''];
}

export function formatPreflightBody(
  marker: string,
  checks: CheckItem[],
  opts?: {
    author?: string;
    closeReason?: string;
    onBehalfOf?: string;
    onBehalfOfUrl?: string;
  }
): string {
  const failed = checks.filter((c) => !c.ok);
  const warned = checks.filter((c) => c.ok && c.warn);
  const greeting = opts?.closeReason
    ? opts.author
      ? `Hey @${opts.author}, thank you for your contribution! Unfortunately, this PR is being closed:`
      : 'Unfortunately, this PR is being closed:'
    : opts?.author
      ? `Hey @${opts.author}, thank you for your contribution! Before I can review this PR, please fix:`
      : 'Fix the items below and push again.';
  return [
    marker,
    ...formatOnBehalfOfNote(opts?.onBehalfOf, opts?.onBehalfOfUrl),
    greeting,
    '',
    ...(opts?.closeReason
      ? [`- **Rejected:** ${opts.closeReason}`]
      : failed.map((f) => `- **${f.label}:** ${f.fixHint || f.detail}`)),
    ...(!opts?.closeReason && warned.length
      ? [
          '',
          '_Optional (preferred):_',
          ...warned.map((w) => `- **${w.label}:** ${w.fixHint || w.detail}`)
        ]
      : []),
    '',
    opts?.closeReason
      ? 'You are welcome to re-open or submit a new PR once the requirements above are met.'
      : 'Once updated, push your changes and the review will re-run automatically!',
    '',
    `<details><summary>❌ Pre-Flight Checks (${failed.length} issue${failed.length === 1 ? '' : 's'})</summary>`,
    '',
    '| Check | Status | Details |',
    '|---|---|---|',
    ...checks.map(
      (c) =>
        `| ${c.label} | ${c.ok ? (c.warn ? '⚠️' : '✅') : '❌'} | ${c.detail} |`
    ),
    '',
    '</details>',
    `<!-- awesome-preflight:${JSON.stringify({ failed: failed.map((f) => f.label) })} -->`
  ].join('\n');
}

export interface AuditReportInput {
  alive: boolean;
  badge: string;
  entry?: { section: string; title: string; url: string };
  fitScore: number | null;
  hardBlockers: string[];
  httpStatus: number;
  marker: string;
  onBehalfOf?: string;
  onBehalfOfUrl?: string;
  payload: Record<string, unknown>;
  predictedSection: string;
  reasons: string[];
  reviewComment?: string;
  safeToAutoMerge: boolean;
  shadowMode: boolean;
  vlmSummary?: string;
  vlmLine?: string;
}

export function formatAuditBody(input: AuditReportInput): string {
  const { entry, fitScore } = input;
  const details = [
    entry
      ? `**Submission:** [${entry.title}](${entry.url}) → \`${entry.section || '(none)'}\``
      : '**Submission:** _(none parsed)_',
    '',
    '| Check | Result |',
    '|---|---|',
    `| Site status | ${input.alive ? `✅ Alive (HTTP ${input.httpStatus})` : `❌ Unreachable (HTTP ${input.httpStatus})`} |`,
    input.vlmLine ? `| Visual / Pricing | ${input.vlmLine} |` : '',
    `| Fit score | **${fitScore != null ? `${(fitScore * 100).toFixed(1)}%` : 'n/a'}** |`,
    input.predictedSection
      ? `| Section match | Submitted: \`${entry?.section}\` · Suggested: \`${input.predictedSection}\` |`
      : '',
    '',
    input.hardBlockers.length
      ? `**Blockers:**\n${input.hardBlockers.map((b) => `- ❌ ${b}`).join('\n')}\n`
      : '',
    input.reasons.length
      ? `**Notes:**\n${input.reasons.map((r) => `- ⚠️ ${r}`).join('\n')}\n`
      : '',
    input.vlmSummary ? `> ${input.vlmSummary}\n` : '',
    input.shadowMode
      ? '_Shadow mode (`UNSAFE_ALLOW_AUTO_MERGE != 1`)._'
      : input.safeToAutoMerge
        ? '_Auto-merge enabled (`UNSAFE_ALLOW_AUTO_MERGE=1`) and all gates passed._'
        : '_Waiting for maintainer review._'
  ]
    .filter((l) => l !== '')
    .join('\n');

  return [
    input.marker,
    ...formatOnBehalfOfNote(input.onBehalfOf, input.onBehalfOfUrl),
    ...(input.reviewComment ? [input.reviewComment.trim(), ''] : []),
    `<details><summary>🤖 Audit details — ${input.badge}</summary>\n\n${details}\n\n</details>`,
    `<!-- awesome-audit:${JSON.stringify(input.payload)} -->`
  ].join('\n');
}
