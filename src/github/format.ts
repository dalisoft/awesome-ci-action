import type { CheckItem } from '../checks/pr.ts';

export function formatPreflightBody(
  marker: string,
  checks: CheckItem[]
): string {
  const failed = checks.filter((c) => !c.ok);
  return [
    marker,
    `### ❌ Pre-Flight Checks Failed (${failed.length} issue${failed.length === 1 ? '' : 's'})`,
    '',
    'Fix the items below and push again. _(Neon DB, Firecrawl & AI audit skipped until pre-flight passes.)_',
    '',
    '| Check | Status | Details |',
    '|---|---|---|',
    ...checks.map(
      (c) => `| ${c.label} | ${c.ok ? '✅' : '❌'} | ${c.detail} |`
    ),
    '',
    '**How to fix:**',
    ...failed.map((f) => `- **${f.label}:** ${f.fixHint || f.detail}`)
  ].join('\n');
}

export interface AuditReportInput {
  alive: boolean;
  badge: string;
  decisionScore: number | null;
  embedScore: number | null;
  entry?: { section: string; title: string; url: string };
  fitScore: number | null;
  hardBlockers: string[];
  httpStatus: number;
  marker: string;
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
  const { entry, fitScore, embedScore, decisionScore } = input;
  const details = [
    entry
      ? `**Submission:** [${entry.title}](${entry.url}) → \`${entry.section || '(none)'}\``
      : '**Submission:** _(none parsed)_',
    '',
    '| Check | Result |',
    '|---|---|',
    `| Site status | ${input.alive ? `✅ Alive (HTTP ${input.httpStatus})` : `❌ Unreachable (HTTP ${input.httpStatus})`} |`,
    input.vlmLine ? `| Visual / Pricing | ${input.vlmLine} |` : '',
    `| Fit score | **${fitScore != null ? `${(fitScore * 100).toFixed(1)}%` : 'n/a'}** (embed=${embedScore?.toFixed(2) ?? '—'}, decision=${decisionScore?.toFixed(2) ?? '—'}) |`,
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
    input.reviewComment ? `${input.reviewComment.trim()}\n` : '',
    `<details><summary>🤖 Audit details — ${input.badge}</summary>\n\n${details}\n\n</details>`,
    `<!-- awesome-audit:${JSON.stringify(input.payload)} -->`
  ]
    .filter(Boolean)
    .join('\n');
}
