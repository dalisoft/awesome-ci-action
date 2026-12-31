import { describe, expect, test } from 'bun:test';
import { join } from 'node:path';
import { evaluateVlmChecks } from '../src/checks/entry.ts';
import { isSkippedAuthor } from '../src/cli/env.ts';
import { DEFAULT_CONFIG } from '../src/config/defaults.ts';
import { loadConfig } from '../src/config/load.ts';
import { formatPreflightBody } from '../src/github/format.ts';
import { formatAuditBody } from '../src/github/format-audit.ts';
import { sanitizeText } from '../src/providers/llm.ts';
import {
  resolveReviewEvent,
  resolveVerdict,
  scoreEntry
} from '../src/providers/score.ts';

describe('config loader & verdict logic', () => {
  test('loads YAML config with reviewer and pr objects', () => {
    const cfg = loadConfig(
      join(import.meta.dir, '..', 'examples', 'awesome-hosting.yml')
    );
    expect(cfg.minimum_account_age).toBe(60);
    expect(cfg.minimum_project_age).toBe(45);
    expect(cfg.require_starred).toBe(true);
    expect(cfg.reviewer.name).toBe('Davlatjon Shavkatov');
    expect(cfg.reviewer.email).toBe('opensource@dalisoft.uz');
    expect(cfg.reviewer.on_behalf_of).toBe('Dav');
    expect(cfg.pr.title).toBe('check');
    expect(cfg.pr.commits).toBe('skip');
    expect(cfg.auto_merge).toBe(false);
  });

  test('keeps shadowMode true when auto_merge is false', () => {
    const out = resolveVerdict(DEFAULT_CONFIG, {
      addedCount: 1,
      alive: true,
      fitScore: 0.93,
      hardBlockers: [],
      reasons: []
    });
    expect(out.verdict).toBe('AUTO_MERGE');
    expect(out.shadowMode).toBe(true);
    expect(out.badge).toBe('🟢 Looks good');
    expect(out.safeToAutoMerge).toBe(false);
  });

  test('enables safeToAutoMerge only when auto_merge=true and all gates pass', () => {
    const enabled = { ...DEFAULT_CONFIG, auto_merge: true };
    const pass = resolveVerdict(enabled, {
      addedCount: 1,
      alive: true,
      fitScore: 0.91,
      hardBlockers: [],
      reasons: []
    });
    expect(pass.safeToAutoMerge).toBe(true);
    expect(pass.badge).toBe('🟢 Approved');

    const blocked = resolveVerdict(enabled, {
      addedCount: 1,
      alive: true,
      fitScore: 0.91,
      hardBlockers: ['Duplicate'],
      reasons: []
    });
    expect(blocked.verdict).toBe('REJECT');
    expect(blocked.safeToAutoMerge).toBe(false);
  });

  test('notes still allow approval but block auto-merge', () => {
    const out = resolveVerdict(
      { ...DEFAULT_CONFIG, auto_merge: true },
      {
        addedCount: 1,
        alive: true,
        fitScore: 0.96,
        hardBlockers: [],
        notes: ['Promo price shown; standard price is listed.'],
        reasons: []
      }
    );
    expect(out.badge).toBe('🟢 Looks good');
    expect(out.verdict).toBe('NEEDS_REVIEW');
    expect(resolveReviewEvent(out.looksGood, out.verdict, ['note'])).toBe(
      'APPROVE'
    );
    expect(out.safeToAutoMerge).toBe(false);
  });

  test('a missing star requests changes and never merges', () => {
    const reasons = ['Please star the repo.'];
    const out = resolveVerdict(
      { ...DEFAULT_CONFIG, auto_merge: true },
      { addedCount: 1, alive: true, fitScore: 0.96, hardBlockers: [], reasons }
    );
    expect(out.safeToAutoMerge).toBe(false);
    expect(resolveReviewEvent(out.looksGood, out.verdict, reasons)).toBe(
      'REQUEST_CHANGES'
    );
  });

  test('sanitizes control characters safely', () => {
    expect(sanitizeText('Hello\u0000\n\tWorld', 50)).toBe('Hello World');
  });

  test('scores directly from VLM fit_score without remote embed or decision', () => {
    const out = scoreEntry(
      {
        description: 'Cloud VPS',
        host: 'example.com',
        rawLine: '',
        section: 'VPS',
        title: 'Example',
        url: 'https://example.com',
        urlKey: 'example.com'
      },
      {
        alive: true,
        fit_score: 0.91,
        has_free_tier: false,
        is_open_source: false,
        is_real_product: true,
        pricing_model: 'paid_only',
        red_flags: [],
        summary: 'Cloud VPS host',
        ui_quality: 'high'
      }
    );
    expect(out.fitScore).toBe(0.91);
  });

  test('suppresses low-confidence local section mismatch in scoreEntry', () => {
    const entry = {
      description: 'Container platform',
      host: 'fly.io',
      rawLine: '',
      section: 'Containers',
      title: 'Fly.io Machines',
      url: 'https://fly.io',
      urlKey: 'fly.io'
    };
    const lowConf = scoreEntry(entry, null, {
      close: () => undefined,
      findNearDuplicate: () => null,
      predictSection: () => ({
        predictedSection: 'Aggregators',
        predictedSim: 0.42,
        targetSim: 0.38
      })
    });
    expect(lowConf.predictedSection).toBe('Containers');
    expect(lowConf.sectionNote).toBeUndefined();

    const highConf = scoreEntry(entry, null, {
      close: () => undefined,
      findNearDuplicate: () => null,
      predictSection: () => ({
        predictedSection: 'GPU Cloud',
        predictedSim: 0.85,
        targetSim: 0.2
      })
    });
    expect(highConf.predictedSection).toBe('GPU Cloud');
    expect(highConf.sectionNote).toContain('GPU Cloud');

    const withVlm = scoreEntry(
      entry,
      {
        alive: true,
        fit_score: 0.94,
        has_free_tier: true,
        is_open_source: false,
        is_real_product: true,
        pricing_model: 'freemium',
        red_flags: [],
        summary: 'Container platform',
        ui_quality: 'high'
      },
      {
        close: () => undefined,
        findNearDuplicate: () => null,
        predictSection: () => ({
          predictedSection: 'BaaS',
          predictedSim: 0.9,
          targetSim: 0.2
        })
      }
    );
    expect(withVlm.predictedSection).toBe('Containers');
    expect(withVlm.sectionNote).toBeUndefined();
  });

  test('enforces per-repo VLM checks (pricing, self-serve, English, API link)', () => {
    const hostingCfg = loadConfig(
      join(import.meta.dir, '..', 'examples', 'awesome-hosting.yml')
    );
    expect(hostingCfg.models.vision).toBe('gpt-6-luna');
    expect(hostingCfg.models.vision_reasoning_effort).toBe('high');
    expect(hostingCfg.checks.verify_pricing_table).toBe(true);

    const flags = evaluateVlmChecks(
      hostingCfg,
      {
        description: 'VPS',
        host: 'example.com',
        pricingUrl: 'https://example.com/api/pricing.json',
        rawLine: '',
        section: 'VPS',
        title: 'Example',
        url: 'https://example.com',
        urlKey: 'example.com'
      },
      {
        alive: true,
        has_free_tier: false,
        has_public_pricing: false,
        is_english: false,
        is_open_source: false,
        is_real_product: true,
        is_self_serve: false,
        price_matches_table: false,
        pricing_model: 'paid_only',
        red_flags: [],
        summary: 'Test',
        ui_quality: 'medium'
      }
    );
    expect(flags).toHaveLength(5);

    const selfHostedFlags = evaluateVlmChecks(
      hostingCfg,
      {
        description: 'Self-hosted | Your infrastructure',
        host: 'coolify.io',
        rawLine:
          '| [Coolify](https://coolify.io) | Self-hosted | Your infrastructure |',
        section: 'Containers',
        title: 'Coolify',
        url: 'https://coolify.io',
        urlKey: 'coolify.io'
      },
      {
        alive: true,
        has_free_tier: true,
        has_public_pricing: false,
        is_english: true,
        is_open_source: true,
        is_real_product: true,
        is_self_serve: false,
        price_matches_table: false,
        pricing_model: 'free_oss',
        red_flags: [],
        summary: 'Self-hosted PaaS',
        ui_quality: 'high'
      }
    );
    expect(selfHostedFlags).toHaveLength(0);
  });

  test('formats PR review comments with on_behalf_of signature and preflight payload', () => {
    const pf = formatPreflightBody(
      '<!-- pf -->',
      [
        {
          detail: '1 unsigned',
          fixHint: 'Sign with GPG',
          id: 'signed_commits',
          label: 'Signed Commits',
          ok: false
        }
      ],
      { author: 'alice', onBehalfOf: 'Dav' }
    );
    expect(pf).toContain('Hey @alice');
    expect(pf).toContain(
      '> [!NOTE]\n> This review was made on behalf of **Dav**.'
    );
    expect(pf).toContain(
      '<!-- awesome-preflight:{"failed":["Signed Commits"]} -->'
    );

    const body = formatAuditBody({
      alive: true,
      badge: '🟢 Approved',
      fitScore: 0.95,
      hardBlockers: [],
      httpStatus: 200,
      marker: '<!-- audit -->',
      onBehalfOf: 'Dav',
      payload: { verdict: 'AUTO_MERGE' },
      predictedSection: 'VPS',
      reasons: [],
      reviewComment: 'Hey @alice, thank you for signing your commits!',
      reviewEvent: 'APPROVE',
      safeToAutoMerge: true,
      shadowMode: false
    });
    expect(body).toContain('Hey @alice, thank you for signing your commits!');
    expect(body).toContain(
      '> [!NOTE]\n> This review was made on behalf of **Dav**.'
    );
  });

  test('skips authorized_access logins including dependabot short form', () => {
    expect(isSkippedAuthor('dalisoft', ['dalisoft', 'dependabot'])).toBe(true);
    expect(isSkippedAuthor('dependabot[bot]', ['dalisoft', 'dependabot'])).toBe(
      true
    );
    expect(isSkippedAuthor('external-user', ['dalisoft', 'dependabot'])).toBe(
      false
    );
  });
});
