import { normalizeUrlKey } from '../config/url-key.ts';
import {
  attachTableNeighbors,
  normalizeTableRow,
  parseTableRow
} from './table.ts';

export interface ParsedEntry {
  description: string;
  host: string;
  neighborRows?: string[];
  pricingUrl?: string;
  rawLine: string;
  section: string;
  tableHeader?: string;
  title: string;
  url: string;
  urlKey: string;
}

const BULLET_LINK_RE =
  /^\s*[-*]\s+\[([^\]]+)\](?:\((https?:\/\/[^\s)]+)\)|\[([^\]]+)\])(?:\s*[-–—:]\s*(.*))?$/;
const BULLET_AUTO_RE = /^\s*[-*]\s+<(https?:\/\/[^>]+)>(?:\s*[-–—:]\s*(.*))?$/;
const REF_DEF_RE = /^\s*\[([^\]]+)\]:\s*(https?:\/\/\S+)/;

export function parseReadmeEntries(
  markdown: string,
  ignoredSections: string[] = []
): ParsedEntry[] {
  const ignored = new Set(ignoredSections.map((s) => s.toLowerCase()));
  const refs = new Map<string, string>();
  const lines = markdown.split(/\r?\n/);
  for (const line of lines) {
    const rm = line.match(REF_DEF_RE);
    if (rm) refs.set(rm[1].toLowerCase(), rm[2].trim());
  }

  const stack: Array<{ level: number; title: string }> = [];
  const items: ParsedEntry[] = [];
  let tableHeader = '';

  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    const h = line.match(/^(#{2,6})\s+(.+?)\s*$/);
    if (h) {
      tableHeader = '';
      const level = h[1].length;
      const title = h[2]
        .replace(/\[([^\]]+)\]\([^)]+\)/g, '$1')
        .replace(/<[^>]+>/g, '')
        .trim();
      while (stack.length && stack[stack.length - 1].level >= level)
        stack.pop();
      stack.push({ level, title });
      continue;
    }
    if (
      /^\s*\|/.test(line) &&
      i + 1 < lines.length &&
      /^\s*\|[\s:-]+\|/.test(lines[i + 1])
    ) {
      tableHeader = normalizeTableRow(line);
      continue;
    }
    const leaf = stack[stack.length - 1]?.title?.toLowerCase() || '';
    if (ignored.has(leaf)) continue;

    const section = stack
      .map((s) => s.title)
      .filter((s) => !ignored.has(s.toLowerCase()))
      .join(' > ');

    const bm = line.match(BULLET_LINK_RE);
    if (bm) {
      const url = bm[2] || refs.get((bm[3] || '').toLowerCase()) || '';
      if (url.startsWith('http')) {
        const { cleanUrl, host, urlKey } = normalizeUrlKey(url);
        items.push({
          description: (bm[4] || '').trim(),
          host,
          rawLine: line.trim(),
          section,
          title: bm[1].trim(),
          url: cleanUrl,
          urlKey
        });
      }
      continue;
    }

    const ba = line.match(BULLET_AUTO_RE);
    if (ba) {
      const { cleanUrl, host, urlKey } = normalizeUrlKey(ba[1]);
      items.push({
        description: (ba[2] || '').trim(),
        host,
        rawLine: line.trim(),
        section,
        title: urlKey,
        url: cleanUrl,
        urlKey
      });
      continue;
    }

    const row = parseTableRow(line, section, refs);
    if (row) items.push(tableHeader ? { ...row, tableHeader } : row);
  }
  return items;
}

export function diffAddedEntries(
  baseMd: string,
  headMd: string,
  ignoredSections: string[] = []
): ParsedEntry[] {
  return diffChangedEntries(baseMd, headMd, ignoredSections).added;
}

export function diffChangedEntries(
  baseMd: string,
  headMd: string,
  ignoredSections: string[] = []
): { added: ParsedEntry[]; updated: ParsedEntry[] } {
  const baseEntries = parseReadmeEntries(baseMd, ignoredSections);
  const headEntries = parseReadmeEntries(headMd, ignoredSections);
  const baseByKey = new Map<string, Set<string>>();
  for (const e of baseEntries) {
    const set = baseByKey.get(e.urlKey) ?? new Set<string>();
    set.add(normalizeTableRow(e.rawLine));
    baseByKey.set(e.urlKey, set);
  }
  const remainingHeadKeys = new Map<string, number>();
  for (const e of headEntries) {
    remainingHeadKeys.set(e.urlKey, (remainingHeadKeys.get(e.urlKey) ?? 0) + 1);
  }
  const removedTitles = new Map<string, number>();
  for (const e of baseEntries) {
    const left = remainingHeadKeys.get(e.urlKey) ?? 0;
    if (left > 0) {
      remainingHeadKeys.set(e.urlKey, left - 1);
    } else {
      const key = e.title.toLowerCase();
      removedTitles.set(key, (removedTitles.get(key) ?? 0) + 1);
    }
  }
  const added: ParsedEntry[] = [];
  const updated: ParsedEntry[] = [];
  const changedIndices = new Set<number>();
  for (let i = 0; i < headEntries.length; i++) {
    const e = headEntries[i];
    const prevLines = baseByKey.get(e.urlKey);
    if (prevLines) {
      if (!prevLines.has(normalizeTableRow(e.rawLine))) {
        updated.push(e);
        changedIndices.add(i);
      }
      continue;
    }
    const titleKey = e.title.toLowerCase();
    const removedCount = removedTitles.get(titleKey) ?? 0;
    if (removedCount > 0) {
      removedTitles.set(titleKey, removedCount - 1);
      updated.push(e);
    } else {
      added.push(e);
    }
    changedIndices.add(i);
  }
  attachTableNeighbors(headEntries, changedIndices);
  return { added, updated };
}
