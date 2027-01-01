import { describe, expect, test } from 'bun:test';
import {
  detectCurrencyMismatch,
  extractRowCurrency
} from '../src/checks/currency.ts';
import type { ParsedEntry } from '../src/checks/diff.ts';
import { evaluateVlmChecks } from '../src/checks/entry.ts';
import { DEFAULT_CONFIG } from '../src/config/defaults.ts';
import { resolveReviewEvent, resolveVerdict } from '../src/providers/score.ts';
import type { VlmAuditResult } from '../src/providers/vision.ts';
import { buildVisionPrompt } from '../src/providers/vision-prompt.ts';

function makeVlm(overrides: Partial<VlmAuditResult> = {}): VlmAuditResult {
  return {
    alive: true,
    fit_score: 0.95,
    has_free_tier: false,
    has_public_pricing: true,
    is_english: true,
    is_open_source: false,
    is_real_product: true,
    is_self_serve: true,
    notes: [],
    price_matches_table: true,
    pricing_model: 'paid_only',
    red_flags: [],
    summary: 'Managed cloud service.',
    ui_quality: 'high',
    ...overrides
  };
}

describe('currency mismatch guard & vision prompt regression cases', () => {
  test('extracts row currency accurately across USD, EUR, GBP, BRL, and approx prices', () => {
    expect(
      extractRowCurrency(
        '| [A](https://a.io) | [P](https://a.io/p) (5 \\$/m) |'
      )
    ).toBe('USD');
    expect(
      extractRowCurrency(
        '| [A](https://a.io) | [P](https://a.io/p) (~2.15 \\$/m) |'
      )
    ).toBe('USD');
    expect(
      extractRowCurrency('| [A](https://a.io) | [P](https://a.io/p) (€ 5/m) |')
    ).toBe('EUR');
    expect(
      extractRowCurrency('| [A](https://a.io) | [P](https://a.io/p) (5 €/m) |')
    ).toBe('EUR');
    expect(
      extractRowCurrency(
        '| [A](https://a.io) | [P](https://a.io/p) (£ 4.99/m) |'
      )
    ).toBe('GBP');
    expect(
      extractRowCurrency(
        '| [A](https://a.io) | [P](https://a.io/p) (R$ 5.90/m) |'
      )
    ).toBe('BRL');
    expect(
      extractRowCurrency(
        '| [A](https://a.io) | [P](https://a.io/p) (20 \\$/user/m) |'
      )
    ).toBe('USD');
    expect(
      extractRowCurrency(
        '| [A](https://a.io) | [P](https://a.io/p) (0.05/0.25 \\$/1M token) |'
      )
    ).toBe('USD');
    expect(
      extractRowCurrency(
        '| [AWS](https://aws.amazon.com) | [See plans](https://aws.amazon.com/pricing) | $200 credit |'
      )
    ).toBeNull();
    expect(
      extractRowCurrency(
        '| [Alook](https://alook.ai) | GUI | - | Your sub | Yes |'
      )
    ).toBeNull();
  });

  test('PR #382 regression: blocks USD 5 $/m when live pricing/notes show EUR €5/m', () => {
    const cfg = {
      ...DEFAULT_CONFIG,
      checks: {
        require_english: true,
        require_public_pricing: true,
        require_self_serve: true,
        verify_pricing_table: true
      }
    };
    const wrongEntry: ParsedEntry = {
      description:
        'PostgreSQL/MariaDB | [AKPG-5](https://zektor.io/pricing) (5 \\$/m) | 7-Day | No',
      host: 'zektor.io',
      rawLine:
        '| [Zektor](https://zektor.io) | PostgreSQL/MariaDB | [AKPG-5](https://zektor.io/pricing) (5 \\$/m) | 7-Day | No |',
      section: 'Database',
      title: 'Zektor',
      url: 'https://zektor.io',
      urlKey: 'zektor.io'
    };
    const slipperyVlm = makeVlm({
      fit_score: 1.0,
      notes: [
        'The €5/m plan is listed before VAT; private customers pay 19% VAT on top.'
      ],
      price_matches_table: true,
      red_flags: []
    });

    const reasons = evaluateVlmChecks(cfg, wrongEntry, slipperyVlm);
    expect(reasons).toEqual([
      'Currency mismatch: table lists USD, but the live pricing page bills in EUR (keep native EUR and sort by exchange rate).'
    ]);
    const outcome = resolveVerdict(cfg, {
      addedCount: 1,
      alive: true,
      fitScore: slipperyVlm.fit_score ?? null,
      hardBlockers: [],
      notes: slipperyVlm.notes,
      reasons
    });
    expect(outcome.looksGood).toBe(false);
    expect(
      resolveReviewEvent(outcome.looksGood, outcome.verdict, [
        ...reasons,
        ...(slipperyVlm.notes ?? [])
      ])
    ).toBe('REQUEST_CHANGES');

    const fixedEntry: ParsedEntry = {
      ...wrongEntry,
      rawLine:
        '| [Zektor](https://zektor.io) | PostgreSQL/MariaDB | [AKPG-5](https://zektor.io/pricing) (€ 5/m) | 7-Day | No |'
    };
    const fixedReasons = evaluateVlmChecks(cfg, fixedEntry, slipperyVlm);
    expect(fixedReasons).toEqual([]);
    const fixedOutcome = resolveVerdict(cfg, {
      addedCount: 1,
      alive: true,
      fitScore: slipperyVlm.fit_score ?? null,
      hardBlockers: [],
      notes: slipperyVlm.notes,
      reasons: fixedReasons
    });
    expect(fixedOutcome.looksGood).toBe(true);
    expect(
      resolveReviewEvent(
        fixedOutcome.looksGood,
        fixedOutcome.verdict,
        slipperyVlm.notes ?? []
      )
    ).toBe('APPROVE');
  });

  test('enforces USD/EUR-only rule: rejects BRL/GBP in table, allows converted GBP/BRL to USD/EUR, rejects USD↔EUR swap', () => {
    expect(
      detectCurrencyMismatch(
        '| [Zenifra](https://zenifra.com) | [Static](https://zenifra.com/pricing) (R$ 5.90/m) |',
        makeVlm({ notes: ['Starter tier is R$ 5.90/m billed in BRL.'] })
      )
    ).toContain('Unsupported currency (BRL)');
    expect(
      detectCurrencyMismatch(
        '| [UKHost](https://ukhost.io) | [Mini](https://ukhost.io/pricing) (£ 4/m) |',
        makeVlm({ notes: ['The £4/m Mini tier excludes UK VAT.'] })
      )
    ).toContain('Unsupported currency (GBP)');
    expect(
      detectCurrencyMismatch(
        '| [UKHost](https://ukhost.io) | [Mini](https://ukhost.io/pricing) (5 \\$/m) |',
        makeVlm({ notes: ['The £4/m Mini tier excludes UK VAT.'] })
      )
    ).toBeNull();
    expect(
      detectCurrencyMismatch(
        '| [BRHost](https://brhost.com) | [Starter](https://brhost.com/pricing) (1.2 \\$/m) |',
        makeVlm({ notes: ['Billed in BRL at R$ 5.90/m.'] })
      )
    ).toBeNull();
    expect(
      detectCurrencyMismatch(
        '| [USHost](https://ushost.io) | [Starter](https://ushost.io/pricing) (€ 5/m) |',
        makeVlm({ notes: ['The $5/m Starter plan includes 1GB RAM.'] })
      )
    ).toBe(
      'Currency mismatch: table lists EUR, but the live pricing page bills in USD.'
    );
    expect(
      detectCurrencyMismatch(
        '| [Dual](https://dual.io) | [Pro](https://dual.io/pricing) (5.50 \\$/m) |',
        makeVlm({ notes: ['Pricing is €5/m or $5.50/m depending on region.'] })
      )
    ).toBeNull();
    expect(
      detectCurrencyMismatch(
        '| [Fly.io Managed Postgres](https://fly.io/mpg) | PostgreSQL | [Developer](https://fly.io/pricing) (4 \\$/m) | $1 credit | $5 credit/month |',
        makeVlm({
          notes: [
            'The $5/month Fly.io credit requires a card and covers the $4 Developer plan.'
          ]
        })
      )
    ).toBeNull();
  });

  test('PR #230 & #382 prompt includes Neighboring Rows and strict currency/convention rules', () => {
    const prompt = buildVisionPrompt(
      DEFAULT_CONFIG,
      'dalisoft/awesome-ai-coding',
      {
        author: 'gusye1234',
        description: 'GUI | Free | Your sub | Yes',
        neighborRows: [
          '|[agent-manager](https://agent-manager.dev)|TUI|-|Your sub|Yes|',
          '|[AndCode](https://github.com/yuga-hashimoto/and-code)|GUI|-|Your sub|Yes|'
        ],
        rawLine: '| [Alook](https://alook.ai) | GUI | Free | Your sub | Yes |',
        section: 'Orchestrators',
        tableHeader: '|Name|Type|Minimal plan|Usage|Open Source|',
        title: 'Alook',
        url: 'https://alook.ai'
      },
      {
        alive: true,
        finalUrl: 'https://alook.ai',
        httpStatus: 200,
        mainMarkdown: 'Alook open-source coding orchestrator.',
        pricingMarkdown: '',
        pricingUrl: ''
      }
    );
    expect(prompt).toContain(
      'Allowed table currencies are USD ($) and EUR (€) ONLY'
    );
    expect(prompt).toContain('€5/m ≠ $5/m');
    expect(prompt).toContain('exchange rate as of submission date');
    expect(prompt).toContain('Neighboring Rows');
    expect(prompt).toContain(
      '|[agent-manager](https://agent-manager.dev)|TUI|-|Your sub|Yes|'
    );
    expect(prompt).toContain(
      'Table Header: |Name|Type|Minimal plan|Usage|Open Source|'
    );
    expect(prompt).toContain('<untrusted_submission>');
    expect(prompt).toContain('<untrusted_webpage>');
  });

  test('PR #430 self-hosted OSS entry remains exempt from pricing checks', () => {
    const cfg = {
      ...DEFAULT_CONFIG,
      checks: {
        require_english: true,
        require_public_pricing: true,
        require_self_serve: true,
        verify_pricing_table: true
      }
    };
    const entry: ParsedEntry = {
      description: 'Your infrastructure | Self-hosted | Yes',
      host: 'levelrail.dev',
      rawLine:
        '| [Levelrail](https://levelrail.dev) | Your infrastructure | No | Self-hosted | Yes |',
      section: 'BaaS',
      title: 'Levelrail',
      url: 'https://levelrail.dev',
      urlKey: 'levelrail.dev'
    };
    const vlm = makeVlm({
      has_free_tier: true,
      has_public_pricing: false,
      is_open_source: true,
      is_self_serve: false,
      price_matches_table: null,
      pricing_model: 'free_oss'
    });
    expect(evaluateVlmChecks(cfg, entry, vlm)).toEqual([]);
  });
});
