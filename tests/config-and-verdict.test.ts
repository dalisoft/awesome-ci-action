import { describe, expect, test } from 'bun:test';
import { join } from 'node:path';
import { evaluateVlmChecks } from '../src/checks/entry.ts';
import { isSkippedAuthor } from '../src/cli/env.ts';
import { DEFAULT_CONFIG } from '../src/config/defaults.ts';
import { loadConfig } from '../src/config/load.ts';
import { formatAuditBody, formatPreflightBody } from '../src/github/format.ts';
import { sanitizeText } from '../src/providers/llm.ts';
import { blendFitScore, resolveVerdict } from '../src/providers/score.ts';

describe('config loader & verdict logic', () => {
  test('loads YAML config with reviewer and pr objects', () => {
    const cfg = loadConfig(
      join(import.meta.dir, '..', 'examples', 'awesome-hosting.yml')
    );
    expect(cfg.minimum_account_age).toBe(45);
    expect(cfg.minimum_project_age).toBe(45);
    expect(cfg.reviewer.name).toBe('Awesome Audit Bot');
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

  test('sanitizes control characters safely', () => {
    expect(sanitizeText('Hello\u0000\n\tWorld', 50)).toBe('Hello World');
  });

  test('blends decision, VLM, and per-repo embed_weight cleanly', () => {
    expect(blendFitScore(0.8, 0.9, null, null, 0.25)).toBe(0.875);
    expect(blendFitScore(0.8, 0.9, null, 0.7, 0)).toBe(0.82);
    expect(blendFitScore(0.8, 0.9, 0.7, null, 0.2)).toBe(0.816);
    expect(blendFitScore(null, 0.9, 0.7, null, 0)).toBe(0.82);
    expect(blendFitScore(null, null, 0.75, null, 0)).toBe(0.75);
    expect(blendFitScore(null, null, null)).toBeNull();
  });

  test('enforces per-repo VLM checks (pricing, self-serve, English, API link)', () => {
    const hostingCfg = loadConfig(
      join(import.meta.dir, '..', 'examples', 'awesome-hosting.yml')
    );
    expect(hostingCfg.checks.embed_weight).toBe(0);
    expect(hostingCfg.models.decision).toBe('');
    expect(hostingCfg.models.vision_reasoning_effort).toBe('high');
    expect(hostingCfg.checks.verify_pricing_table).toBe(true);
    expect(blendFitScore(null, null, null, 0.88, 0)).toBe(0.88);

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
  });

  test('loads optional decision_secondary model from env', () => {
    process.env.INPUT_DECISION_SECONDARY_MODEL = 'nace-ai/drex-max-v2';
    try {
      const cfg = loadConfig();
      expect(cfg.models.decision_secondary).toBe('nace-ai/drex-max-v2');
    } finally {
      delete process.env.INPUT_DECISION_SECONDARY_MODEL;
    }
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
    expect(pf).toContain('This review was made on behalf of Dav.');
    expect(pf).toContain(
      '<!-- awesome-preflight:{"failed":["Signed Commits"]} -->'
    );

    const body = formatAuditBody({
      alive: true,
      badge: '🟢 AUTO-MERGE',
      decisionScore: null,
      embedScore: null,
      fitScore: 0.95,
      hardBlockers: [],
      httpStatus: 200,
      marker: '<!-- audit -->',
      onBehalfOf: 'Dav',
      payload: { verdict: 'AUTO_MERGE' },
      predictedSection: 'VPS',
      reasons: [],
      reviewComment: 'Hey @alice, thank you for signing your commits!',
      safeToAutoMerge: true,
      shadowMode: false
    });
    expect(body).toContain('Hey @alice, thank you for signing your commits!');
    expect(body).toContain('This review was made on behalf of Dav.');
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
