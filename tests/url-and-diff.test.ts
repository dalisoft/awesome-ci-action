import { describe, expect, test } from 'bun:test';
import { diffAddedEntries, parseReadmeEntries } from '../src/checks/diff.ts';
import { extractGitHubRepo } from '../src/checks/project.ts';
import { checkUrlHygiene } from '../src/checks/url.ts';
import { normalizeUrlKey } from '../src/config/url-key.ts';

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
});
