import { normalizeUrlKey } from '../config/url-key.ts';

export interface ParsedEntry {
  description: string;
  host: string;
  rawLine: string;
  section: string;
  title: string;
  url: string;
  urlKey: string;
}

const LINK_RE =
  /^\s*[-*]\s+\[([^\]]+)\]\((https?:\/\/[^\s)]+)\)(?:\s*[-–—:]\s*(.*))?$/;

export function parseReadmeEntries(
  markdown: string,
  ignoredSections: string[] = []
): ParsedEntry[] {
  const ignored = new Set(ignoredSections.map((s) => s.toLowerCase()));
  const stack: Array<{ level: number; title: string }> = [];
  const items: ParsedEntry[] = [];

  for (const line of markdown.split(/\r?\n/)) {
    const h = line.match(/^(#{2,6})\s+(.+?)\s*$/);
    if (h) {
      const level = h[1].length;
      const title = h[2].replace(/\[([^\]]+)\]\([^)]+\)/g, '$1').trim();
      while (stack.length && stack[stack.length - 1].level >= level)
        stack.pop();
      stack.push({ level, title });
      continue;
    }
    const leaf = stack[stack.length - 1]?.title?.toLowerCase() || '';
    if (ignored.has(leaf)) continue;

    const m = line.match(LINK_RE);
    if (!m) continue;
    const [, title, url, desc = ''] = m;
    const { cleanUrl, host, urlKey } = normalizeUrlKey(url);
    const section = stack
      .map((s) => s.title)
      .filter((s) => !ignored.has(s.toLowerCase()))
      .join(' > ');

    items.push({
      description: desc.trim(),
      host,
      rawLine: line.trim(),
      section,
      title: title.trim(),
      url: cleanUrl,
      urlKey
    });
  }
  return items;
}

export function diffAddedEntries(
  baseMd: string,
  headMd: string,
  ignoredSections: string[] = []
): ParsedEntry[] {
  const baseKeys = new Set(
    parseReadmeEntries(baseMd, ignoredSections).map((e) => e.urlKey)
  );
  return parseReadmeEntries(headMd, ignoredSections).filter(
    (e) => !baseKeys.has(e.urlKey)
  );
}
