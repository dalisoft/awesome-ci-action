import { afterEach, describe, expect, test } from 'bun:test';
import { diffChangedEntries, parseReadmeEntries } from '../src/checks/diff.ts';
import { runEntryChecks } from '../src/checks/entry.ts';
import { DEFAULT_CONFIG } from '../src/config/defaults.ts';

const realFetch = globalThis.fetch;

afterEach(() => {
  globalThis.fetch = realFetch;
});

function mockFetch(handlers: {
  finalUrl?: string;
  github?: { archived: boolean; created_at: string; stargazers_count: number };
  rdapRegisteredAt?: string;
}) {
  globalThis.fetch = (async (input: string | URL | Request) => {
    const url = typeof input === 'string' ? input : input.toString();
    if (url.startsWith('https://rdap.org/domain/')) {
      if (!handlers.rdapRegisteredAt) return new Response('', { status: 404 });
      return Response.json({
        events: [
          { eventAction: 'registration', eventDate: handlers.rdapRegisteredAt }
        ]
      });
    }
    if (url.startsWith('https://api.github.com/repos/')) {
      if (!handlers.github) return new Response('', { status: 404 });
      return Response.json(handlers.github);
    }
    const res = new Response('', { status: 200 });
    Object.defineProperty(res, 'url', { value: handlers.finalUrl ?? url });
    return res;
  }) as unknown as typeof fetch;
}

const BASE_MD = [
  '## Containers',
  '| Name | Pricing | Free Trial | Free Tier | Status |',
  '|---|---|---|---|---|',
  '| [Deployka](https://deployka.dev) | [Nano](https://deployka.dev/pricing) (1.09 $/m) | 30-Day | No | |',
  '| [Fly.io Machines](https://fly.io/docs/machines) | [Pay-as-you-Go](https://fly.io/pricing) | No | No | |'
].join('\n');

describe('runEntryChecks & PR entry flows', () => {
  test('passes a valid new entry PR', async () => {
    mockFetch({ rdapRegisteredAt: '2020-01-01T00:00:00Z' });
    const headMd = `${BASE_MD}\n| [Sliplane](https://sliplane.io) | [Base](https://sliplane.io/pricing) (9 $/m) | No | No | |`;
    const baseEntries = parseReadmeEntries(BASE_MD);
    const { added, updated } = diffChangedEntries(BASE_MD, headMd);

    expect(added).toHaveLength(1);
    expect(updated).toHaveLength(0);

    const checks = await runEntryChecks(
      added[0],
      baseEntries,
      DEFAULT_CONFIG,
      'tok',
      false
    );
    expect(checks.every((c) => c.ok)).toBe(true);
    expect(checks.find((c) => c.id === 'readme_dedup')?.ok).toBe(true);
    expect(checks.find((c) => c.id === 'project_age')?.ok).toBe(true);
  });

  test('passes an update to an existing entry with the same URL', async () => {
    mockFetch({ rdapRegisteredAt: '2026-12-30T00:00:00Z' });
    const headMd = BASE_MD.replace(
      '(1.09 $/m) | 30-Day',
      '(1.49 $/m) | 14-Day'
    );
    const baseEntries = parseReadmeEntries(BASE_MD);
    const { added, updated } = diffChangedEntries(BASE_MD, headMd);

    expect(added).toHaveLength(0);
    expect(updated).toHaveLength(1);
    expect(updated[0].title).toBe('Deployka');

    const checks = await runEntryChecks(
      updated[0],
      baseEntries,
      DEFAULT_CONFIG,
      'tok',
      true
    );
    expect(checks.every((c) => c.ok)).toBe(true);
    expect(checks.find((c) => c.id === 'readme_dedup')).toBeUndefined();
    expect(checks.find((c) => c.id === 'project_age')).toBeUndefined();
  });

  test('rejects a duplicate entry when the existing row is still present', async () => {
    mockFetch({ rdapRegisteredAt: '2020-01-01T00:00:00Z' });
    const headMd = `${BASE_MD}\n| [Fly.io Machines](https://docs.fly.io/machines) | [Pay-as-you-Go](https://fly.io/pricing) | No | No | |`;
    const baseEntries = parseReadmeEntries(BASE_MD);
    const { added, updated } = diffChangedEntries(BASE_MD, headMd);

    expect(added).toHaveLength(1);
    expect(updated).toHaveLength(0);

    const checks = await runEntryChecks(
      added[0],
      baseEntries,
      DEFAULT_CONFIG,
      'tok',
      false
    );
    expect(checks.find((c) => c.id === 'readme_dedup')?.ok).toBe(false);
  });

  test('flags domain redirects and redirected duplicates', async () => {
    mockFetch({
      finalUrl: 'https://deployka.dev',
      rdapRegisteredAt: '2020-01-01T00:00:00Z'
    });
    const headMd = `${BASE_MD}\n| [NewAlias](https://alias-deployka.com) | [Nano](https://alias-deployka.com/pricing) | No | No | |`;
    const baseEntries = parseReadmeEntries(BASE_MD);
    const { added } = diffChangedEntries(BASE_MD, headMd);

    const checks = await runEntryChecks(
      added[0],
      baseEntries,
      DEFAULT_CONFIG,
      'tok',
      false
    );
    expect(checks.find((c) => c.id === 'readme_dedup')?.ok).toBe(false);
    expect(checks.find((c) => c.id === 'domain_redirect')?.ok).toBe(false);
  });

  test('enforces project age and auto-close threshold for new entries', async () => {
    const yesterday = new Date(Date.now() - 86400000).toISOString();
    mockFetch({ rdapRegisteredAt: yesterday });
    const headMd = `${BASE_MD}\n| [BrandNew](https://brandnew.host) | [Free](https://brandnew.host/pricing) | No | Yes | |`;
    const { added } = diffChangedEntries(BASE_MD, headMd);

    const checks = await runEntryChecks(
      added[0],
      parseReadmeEntries(BASE_MD),
      { ...DEFAULT_CONFIG, auto_close_project_age: 7, minimum_project_age: 45 },
      'tok',
      false
    );
    const ageCheck = checks.find((c) => c.id === 'project_age');
    expect(ageCheck?.ok).toBe(false);
    expect(ageCheck?.closeReason).toContain('minimum is **45 days**');
  });

  test('treats a replaced row with the same title and a new URL as an update', async () => {
    mockFetch({ rdapRegisteredAt: '2020-01-01T00:00:00Z' });
    const headMd = [
      '## Containers',
      '| Name | Pricing | Free Trial | Free Tier | Status |',
      '|---|---|---|---|---|',
      '| [Fly.io Machines](https://docs.fly.io/machines) | [Pay-as-you-Go](https://fly.io/pricing) (2.19 \\$/m) | $1 credit | $5 credit / month | |',
      '| [Deployka](https://deployka.dev) | [Nano](https://deployka.dev/pricing) (1.09 $/m) | 30-Day | No | |'
    ].join('\n');
    const baseEntries = parseReadmeEntries(BASE_MD);
    const { added, updated } = diffChangedEntries(BASE_MD, headMd);

    expect(added).toHaveLength(0);
    expect(updated).toHaveLength(1);
    expect(updated[0].title).toBe('Fly.io Machines');
    expect(updated[0].urlKey).toBe('docs.fly.io/machines');

    const checks = await runEntryChecks(
      updated[0],
      baseEntries,
      DEFAULT_CONFIG,
      'tok',
      added.length === 0
    );
    expect(checks.every((c) => c.ok)).toBe(true);
    expect(checks.find((c) => c.id === 'readme_dedup')).toBeUndefined();
  });

  test('does not treat removing one project and adding another as an update', () => {
    const headMd = BASE_MD.replace(
      '| [Fly.io Machines](https://fly.io/docs/machines) | [Pay-as-you-Go](https://fly.io/pricing) | No | No | |',
      '| [OtherHost](https://otherhost.dev) | [Starter](https://otherhost.dev/pricing) (5 $/m) | No | No | |'
    );
    const { added, updated } = diffChangedEntries(BASE_MD, headMd);
    expect(added).toHaveLength(1);
    expect(added[0].title).toBe('OtherHost');
    expect(updated).toHaveLength(0);
  });

  test('validates GitHub health for repository entries', async () => {
    mockFetch({
      github: {
        archived: false,
        created_at: '2020-01-01T00:00:00Z',
        stargazers_count: 50
      }
    });
    const headMd = `${BASE_MD}\n| [CoolTool](https://github.com/acme/cooltool) | Open Source | No | Yes | |`;
    const { added } = diffChangedEntries(BASE_MD, headMd);

    const checks = await runEntryChecks(
      added[0],
      parseReadmeEntries(BASE_MD),
      DEFAULT_CONFIG,
      'tok',
      false
    );
    expect(checks.find((c) => c.id === 'github_health')?.ok).toBe(true);
  });
});
