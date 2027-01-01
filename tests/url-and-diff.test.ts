import { describe, expect, test } from 'bun:test';
import {
  diffAddedEntries,
  diffChangedEntries,
  parseReadmeEntries
} from '../src/checks/diff.ts';
import { extractGitHubRepo } from '../src/checks/project.ts';
import { checkUrlHygiene } from '../src/checks/url.ts';
import { normalizeUrlKey } from '../src/config/url-key.ts';
import { htmlToMarkdown } from '../src/providers/html-md.ts';

describe('url-key & diff parser', () => {
  test('normalizes URLs consistently', () => {
    const a = normalizeUrlKey('https://www.Example.com/App///');
    expect(a.host).toBe('example.com');
    expect(a.urlKey).toBe('example.com/app');
  });

  test('parses README sections and diffs added entries', () => {
    const base = [
      '## Contents',
      '### Containers',
      '- [Coolify](https://coolify.io) - Self-hostable PaaS.'
    ].join('\n');
    const head = `${base}\n- [Sliplane](https://sliplane.io) - Simple Docker hosting.`;

    const baseEntries = parseReadmeEntries(base, ['contents']);
    expect(baseEntries).toHaveLength(1);
    expect(baseEntries[0].section).toBe('Containers');

    const added = diffAddedEntries(base, head, ['contents']);
    expect(added).toHaveLength(1);
    expect(added[0].title).toBe('Sliplane');
    expect(added[0].section).toBe('Containers');
  });

  test('flags tracking params, http, shorteners, and blocked hosts', () => {
    const clean = checkUrlHygiene(
      {
        description: 'Great host',
        host: 'sliplane.io',
        rawLine: '',
        section: 'Containers',
        title: 'Sliplane',
        url: 'https://sliplane.io',
        urlKey: 'sliplane.io'
      },
      ['x.com']
    );
    expect(clean.ok).toBe(true);

    const dirty = checkUrlHygiene(
      {
        description: 'Tracked',
        host: 'bit.ly',
        rawLine: '',
        section: 'Containers',
        title: 'Spam',
        url: 'http://bit.ly/abc?utm_source=x',
        urlKey: 'bit.ly/abc'
      },
      ['x.com']
    );
    expect(dirty.ok).toBe(false);
  });

  test('extracts GitHub owner/repo cleanly', () => {
    expect(
      extractGitHubRepo('https://github.com/dalisoft/awesome-hosting')
    ).toBe('dalisoft/awesome-hosting');
    expect(extractGitHubRepo('https://sliplane.io')).toBeNull();
  });

  test('parses markdown tables, multi-column rows, and bare autolinks', () => {
    const md = [
      '## VPS',
      '| [Fasting Host](https://fasting.host) | [Nano](https://fasting.host/vps) (4.99 $/m) | No |',
      '## Headless CMS',
      '| moduix | Multiple | <https://github.com/Blinks44/moduix> | <https://moduix.dev> | - |',
      '## Resources',
      '- <https://toolbout.com/compare>'
    ].join('\n');

    const entries = parseReadmeEntries(md, []);
    expect(entries).toHaveLength(3);
    expect(entries[0].title).toBe('Fasting Host');
    expect(entries[0].pricingUrl).toBe('https://fasting.host/vps');
    expect(entries[1].title).toBe('moduix');
    expect(entries[1].url).toBe('https://moduix.dev');
    expect(entries[2].url).toBe('https://toolbout.com/compare');
  });

  test('converts HTML to clean Markdown and strips nav/footer/scripts', () => {
    const html =
      '<nav>Menu</nav><main><h1>Pricing</h1><table><tr><th>Plan</th><th>Price</th></tr><tr><td>VPS</td><td>$5/m</td></tr></table><a href="/buy">Buy</a></main><footer>Copyright</footer>';
    const md = htmlToMarkdown(html);
    expect(md).toContain('# Pricing');
    expect(md).toContain('| VPS | $5/m |');
    expect(md).toContain('[Buy](/buy)');
    expect(md).not.toContain('Menu');
    expect(md).not.toContain('Copyright');
  });

  test('detects updates to existing table entries without marking as empty', () => {
    const base =
      '## Aggregators\n| Name | Type | Providers |\n|---|---|---|\n| [SpotVPS](https://spotvps.com) | VPS | 12 |\n';
    const head =
      '## Aggregators\n| Name | Type | Providers |\n|---|---|---|\n| [SpotVPS](https://spotvps.com) | VPS | 19 |\n';
    const { added, updated } = diffChangedEntries(base, head, []);
    expect(added).toHaveLength(0);
    expect(updated).toHaveLength(1);
    expect(updated[0].title).toBe('SpotVPS');
  });

  test('ignores table column padding reformatting from rumdl fmt', () => {
    const base = [
      '## Databases',
      '| Name | Minimal plan |',
      '|---|---|',
      '| [Neon](https://neon.tech) | [Launch](https://neon.tech/pricing) (5 $/m) |',
      '| [Turso](https://turso.tech) | [Developer](https://turso.tech/pricing) (5 $/m) |'
    ].join('\n');
    const head = [
      '## Databases',
      '| Name                               | Minimal plan                                       |',
      '|------------------------------------|----------------------------------------------------|',
      '| [Neon](https://neon.tech)          | [Launch](https://neon.tech/pricing) (5 $/m)        |',
      '| [Turso](https://turso.tech)        | [Developer](https://turso.tech/pricing) (9 $/m)    |'
    ].join('\n');
    const { added, updated } = diffChangedEntries(base, head, []);
    expect(added).toHaveLength(0);
    expect(updated).toHaveLength(1);
    expect(updated[0].title).toBe('Turso');
    expect(updated[0].tableHeader).toBe('|Name|Minimal plan|');
    expect(updated[0].neighborRows).toEqual([
      '|[Neon](https://neon.tech)|[Launch](https://neon.tech/pricing) (5 $/m)|'
    ]);
  });

  test('attaches neighboring table rows for currency & column conventions (PR #382 & #230)', () => {
    const dbBase = [
      '## Database',
      '| Name | Engine | Minimal plan | Trial | Free |',
      '|---|---|---|---|---|',
      '| [Redis Cloud](https://redis.com) | Redis | [Fixed](https://redis.com/pricing) (5 \\$/m) | No | 30Mb |',
      '| [Turso](https://turso.tech) | SQLite | [Developer](https://turso.tech/pricing) (5 \\$/m) | No | Yes |',
      '| [clever cloud](https://www.clever-cloud.com) | Any | [XXS](https://www.clever-cloud.com/pricing) (€ 5.25/m) | No | 10Mb |',
      '| [Scalingo](https://scalingo.com) | Any | [Starter](https://scalingo.com/pricing) (€ 7.2/m) | No | Yes |'
    ].join('\n');
    const dbHead = dbBase.replace(
      '| [clever cloud]',
      '| [Zektor](https://zektor.io) | PostgreSQL | [AKPG-5](https://zektor.io/pricing) (€ 5/m) | 7-Day | No |\n| [clever cloud]'
    );
    const dbDiff = diffChangedEntries(dbBase, dbHead, []);
    expect(dbDiff.added).toHaveLength(1);
    expect(dbDiff.added[0].neighborRows).toHaveLength(4);
    expect(dbDiff.added[0].neighborRows?.[1]).toContain('Turso');
    expect(dbDiff.added[0].neighborRows?.[2]).toContain('€ 5.25/m');

    const orchBase = [
      '## Orchestrators',
      '| Name | Type | Minimal plan | Usage | Open Source |',
      '|---|---|---|---|---|',
      '| [agent-manager](https://agent-manager.dev) | TUI | - | Your sub | Yes |',
      '| [AgentBox](https://agent-box.sh) | CLI | - | Your sub | Yes |',
      '| [AndCode](https://github.com/yuga-hashimoto/and-code) | GUI | - | Your sub | Yes |',
      '## Resources',
      '- <https://codeai.sh/>'
    ].join('\n');
    const orchHead = orchBase.replace(
      '| [AndCode]',
      '| [Alook](https://alook.ai) | GUI | Free | Your sub | Yes |\n| [AndCode]'
    );
    const orchDiff = diffChangedEntries(orchBase, orchHead, []);
    expect(orchDiff.added).toHaveLength(1);
    expect(orchDiff.added[0].neighborRows).toEqual([
      '|[agent-manager](https://agent-manager.dev)|TUI|-|Your sub|Yes|',
      '|[AgentBox](https://agent-box.sh)|CLI|-|Your sub|Yes|',
      '|[AndCode](https://github.com/yuga-hashimoto/and-code)|GUI|-|Your sub|Yes|'
    ]);
  });

  test('excludes sibling PR-added rows and non-table sections from neighborRows', () => {
    const base = [
      '## Orchestrators',
      '| Name | Minimal plan |',
      '|---|---|',
      '| [AgentBox](https://agent-box.sh) | - |',
      '## Resources',
      '- <https://example.org/a>'
    ].join('\n');
    const head = [
      '## Orchestrators',
      '| Name | Minimal plan |',
      '|---|---|',
      '| [AgentBox](https://agent-box.sh) | - |',
      '| [Alook](https://alook.ai) | Free |',
      '| [Other](https://other.dev) | Free |',
      '## Resources',
      '- <https://example.org/a>',
      '- <https://example.org/b>'
    ].join('\n');
    const { added } = diffChangedEntries(base, head, []);
    expect(added).toHaveLength(3);
    expect(added[0].neighborRows).toEqual([
      '|[AgentBox](https://agent-box.sh)|-|'
    ]);
    expect(added[1].neighborRows).toEqual([
      '|[AgentBox](https://agent-box.sh)|-|'
    ]);
    expect(added[2].neighborRows).toBeUndefined();
  });
});
