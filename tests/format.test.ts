import { describe, expect, test } from 'bun:test';
import {
  applyStatusBadge,
  extractStatusLegend,
  normalizeSuggestedBadge
} from '../src/checks/status.ts';
import { formatAuditBody, formatPreflightBody } from '../src/github/format.ts';

describe('formatPreflightBody', () => {
  test('places [!NOTE] on_behalf_of banner at the top', () => {
    const body = formatPreflightBody(
      '<!-- awesome-audit-preflight -->',
      [
        {
          detail: '1 unsigned commit(s)',
          fixHint: 'Sign commits.',
          id: 'signed_commits',
          label: 'Signed Commits',
          ok: false
        }
      ],
      {
        author: 'alice',
        onBehalfOf: 'Dav',
        onBehalfOfUrl: 'https://github.com/dalisoft'
      }
    );
    const lines = body.split('\n');
    expect(lines[0]).toBe('<!-- awesome-audit-preflight -->');
    expect(lines[1]).toBe('> [!NOTE]');
    expect(lines[2]).toBe(
      '> This review was made on behalf of [**Dav**](https://github.com/dalisoft).'
    );
    expect(lines[3]).toBe('');
    expect(lines[4]).toContain('Hey @alice');
  });

  test('formats strict rejection when closeReason is set', () => {
    const body = formatPreflightBody(
      '<!-- awesome-audit-preflight -->',
      [
        {
          closeReason: 'Project is only 1 day(s) old.',
          detail: '**1d** old',
          id: 'project_age',
          label: 'Project / Domain Age (≥ 45d)',
          ok: false
        }
      ],
      {
        author: 'bob',
        closeReason: 'Project is only 1 day(s) old.',
        onBehalfOf: 'Dav',
        onBehalfOfUrl: 'https://github.com/dalisoft'
      }
    );
    expect(body).toContain('Hey @bob, thank you for your contribution!');
    expect(body).toContain('Project is only 1 day(s) old.');
    expect(body).not.toContain('Before I can review');
  });
});

describe('formatAuditBody', () => {
  test('places [!NOTE] on_behalf_of banner above reviewComment', () => {
    const body = formatAuditBody({
      alive: true,
      badge: '✅ AUTO_MERGE',
      entry: { section: 'VPS', title: 'Acme', url: 'https://acme.dev' },
      fitScore: 0.92,
      hardBlockers: [],
      httpStatus: 200,
      marker: '<!-- awesome-audit-report -->',
      onBehalfOf: 'Dav',
      payload: { verdict: 'AUTO_MERGE' },
      predictedSection: 'VPS',
      reasons: [],
      reviewComment: 'LGTM!',
      safeToAutoMerge: false,
      shadowMode: true
    });
    const lines = body.split('\n');
    expect(lines[0]).toBe('<!-- awesome-audit-report -->');
    expect(lines[1]).toBe('> [!NOTE]');
    expect(lines[2]).toBe('> This review was made on behalf of **Dav**.');
    expect(lines[3]).toBe('');
    expect(lines[4]).toBe('LGTM!');
  });

  test('extracts Status legend, rejects ✅, and applies suggested status badge', () => {
    const md =
      '# List\n## Status\n- ✅ – Verified\n- ⚠️ – Not trusted or broken link\n- 🛑 - End of life\n## Contents\n';
    const legend = extractStatusLegend(md);
    expect(legend).toContain('⚠️');
    expect(normalizeSuggestedBadge('✅', legend)).toBeNull();
    expect(normalizeSuggestedBadge('⚠️', legend)).toBe('⚠️');
    expect(applyStatusBadge('| [Acme](https://acme.dev) | $5/m |', '⚠️')).toBe(
      '| [Acme](https://acme.dev) ⚠️ | $5/m |'
    );
  });
});
