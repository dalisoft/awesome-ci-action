import { normalizeUrlKey } from '../config/url-key.ts';
import type { ParsedEntry } from './diff.ts';

const TABLE_SEP_RE = /^\s*\|[\s:-]+\|/;

function extractPricingHint(rawLine: string, primaryUrl: string): string {
  const urls = [...rawLine.matchAll(/https?:\/\/[^\s)>\]"]+/g)].map(
    (m) => m[0]
  );
  return (
    urls.find(
      (u) =>
        u !== primaryUrl && !u.includes('github.com') && u.startsWith('http')
    ) || ''
  );
}

export function parseTableRow(
  line: string,
  section: string,
  refs: Map<string, string>
): ParsedEntry | null {
  if (!/^\s*\|/.test(line) || TABLE_SEP_RE.test(line)) return null;
  const cells = line
    .split('|')
    .slice(1, -1)
    .map((c) => c.trim());
  if (cells.length < 2) return null;

  const firstLink = cells[0].match(
    /\[([^\]]+)\](?:\((https?:\/\/[^\s)]+)\)|\[([^\]]+)\])/
  );
  if (firstLink) {
    const url =
      firstLink[2] || refs.get((firstLink[3] || '').toLowerCase()) || '';
    if (!url.startsWith('http')) return null;
    const { cleanUrl, host, urlKey } = normalizeUrlKey(url);
    return {
      description: cells.slice(1).filter(Boolean).join(' | '),
      host,
      pricingUrl: extractPricingHint(line, url) || undefined,
      rawLine: line.trim(),
      section,
      title: firstLink[1].trim(),
      url: cleanUrl,
      urlKey
    };
  }

  const foundUrls: string[] = [];
  for (const cell of cells.slice(1)) {
    const u =
      cell.match(/<(https?:\/\/[^>]+)>/)?.[1] ||
      cell.match(/\((https?:\/\/[^\s)]+)\)/)?.[1];
    if (u) foundUrls.push(u);
  }
  const picked =
    foundUrls.find((u) => !u.includes('github.com')) || foundUrls[0];
  if (!picked) return null;
  const { cleanUrl, host, urlKey } = normalizeUrlKey(picked);
  return {
    description: cells.slice(1).filter(Boolean).join(' | '),
    host,
    rawLine: line.trim(),
    section,
    title: cells[0].replace(/[*_`]/g, '').trim(),
    url: cleanUrl,
    urlKey
  };
}

export function normalizeTableRow(rawLine: string): string {
  const trimmed = rawLine.trim();
  if (!trimmed.startsWith('|')) return trimmed;
  return trimmed
    .split('|')
    .map((c) => c.trim())
    .join('|');
}

export function attachTableNeighbors(
  entries: ParsedEntry[],
  excludeIndices: ReadonlySet<number> = new Set(),
  radius = 2
): void {
  for (let i = 0; i < entries.length; i++) {
    const cur = entries[i];
    if (!cur.tableHeader) continue;

    const before: string[] = [];
    for (let j = i - 1; j >= 0 && before.length < radius; j--) {
      const cand = entries[j];
      if (cand.section !== cur.section || cand.tableHeader !== cur.tableHeader)
        break;
      if (excludeIndices.has(j) || cand.urlKey === cur.urlKey) continue;
      before.unshift(normalizeTableRow(cand.rawLine));
    }

    const after: string[] = [];
    for (let j = i + 1; j < entries.length && after.length < radius; j++) {
      const cand = entries[j];
      if (cand.section !== cur.section || cand.tableHeader !== cur.tableHeader)
        break;
      if (excludeIndices.has(j) || cand.urlKey === cur.urlKey) continue;
      after.push(normalizeTableRow(cand.rawLine));
    }

    const neighbors = [...before, ...after];
    if (neighbors.length) cur.neighborRows = neighbors;
  }
}
