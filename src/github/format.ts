import type { CheckItem } from '../checks/pr.ts';

export function formatOnBehalfOfNote(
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
      ? `Hey @${opts.author}, thank you for your contribution!`
      : 'Thank you for your contribution!'
    : opts?.author
      ? `Hey @${opts.author}, thank you for your contribution! Before I can review this PR, please fix:`
      : 'Fix the items below and push again.';
  return [
    marker,
    ...formatOnBehalfOfNote(opts?.onBehalfOf, opts?.onBehalfOfUrl),
    greeting,
    '',
    ...(opts?.closeReason
      ? [opts.closeReason]
      : [
          ...failed.map((f) => `- **${f.label}:** ${f.fixHint || f.detail}`),
          ...(warned.length
            ? [
                '',
                '_Optional (preferred):_',
                ...warned.map(
                  (w) => `- **${w.label}:** ${w.fixHint || w.detail}`
                )
              ]
            : []),
          '',
          'Once updated, push your changes and the review will re-run automatically!'
        ]),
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
