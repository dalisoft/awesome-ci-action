import { describe, expect, test } from 'bun:test';
import {
  applyStatusBadge,
  extractStatusLegend,
  normalizeSuggestedBadge
} from '../src/checks/status.ts';
import { formatPreflightBody } from '../src/github/format.ts';
import { formatAuditBody } from '../src/github/format-audit.ts';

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
      reviewEvent: 'APPROVE',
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

  test('separates blocks from the table and hides internal config', () => {
    const body = formatAuditBody({
      alive: true,
      author: 'alice',
      badge: '🟢 Looks good',
      entry: { section: 'SaaS', title: 'Acme', url: 'https://acme.dev' },
      fitScore: 0.96,
      freePlan: 'Yes (Freemium)',
      hardBlockers: [],
      httpStatus: 200,
      marker: '<!-- m -->',
      notes: ['Promo is $10/m; the standard $20/m is listed correctly.'],
      openSource: false,
      payload: {},
      predictedSection: 'SaaS',
      pricingFound: true,
      reasons: [],
      reviewEvent: 'APPROVE',
      safeToAutoMerge: false,
      shadowMode: true,
      starred: true,
      vlmSummary: 'An AI app builder.'
    });
    expect(body).toContain('`SaaS`\n\n| Check | Result |');
    expect(body).toContain('| Free plan | Yes (Freemium) |');
    expect(body).toContain('| Open Source | No |');
    expect(body).toContain('| Pricing | Found |');
    expect(body).toContain('| Section | ✅ SaaS |\n\n**Notes:**\n\n- ℹ️ Promo');
    expect(body).toContain(
      '</details>\n\n_Looks good. A maintainer will merge this PR._'
    );
    expect(body).toContain('| Starred | ✅ @alice starred this repo |');
    expect(body).not.toContain('Needs attention');
    expect(body).not.toContain('UNSAFE_ALLOW_AUTO_MERGE');
  });

  test('shows the review-only line below details', () => {
    const body = formatAuditBody({
      alive: true,
      badge: '🟡 NEEDS REVIEW',
      fitScore: 0.8,
      hardBlockers: [],
      httpStatus: 200,
      marker: '<!-- m -->',
      payload: {},
      predictedSection: '',
      reasons: ['AI-review decision: Category mismatch, belongs under PaaS.'],
      reviewEvent: 'REQUEST_CHANGES',
      safeToAutoMerge: false,
      shadowMode: true
    });
    expect(body).toContain(
      '</details>\n\n_Review-only mode. See requested changes above._'
    );
    expect(body).toContain('- ⚠️ AI-review decision: Category mismatch');
  });

  test('omits the Notes heading when there are no notes', () => {
    const body = formatAuditBody({
      alive: true,
      badge: '🟢 Looks good',
      fitScore: 0.96,
      hardBlockers: [],
      httpStatus: 200,
      marker: '<!-- m -->',
      notes: [],
      payload: {},
      predictedSection: '',
      reasons: [],
      reviewEvent: 'APPROVE',
      safeToAutoMerge: false,
      shadowMode: true
    });
    expect(body).not.toContain('Notes:');
    expect(body).not.toContain('Starred');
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
