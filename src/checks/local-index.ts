import { Database } from 'bun:sqlite';
import type { ParsedEntry } from './diff.ts';

const DIM = 512;

export interface LocalSectionMatch {
  predictedSection: string;
  predictedSim: number;
  targetSim: number | null;
}

export interface LocalIndex {
  close: () => void;
  findNearDuplicate: (entry: ParsedEntry) => ParsedEntry | null;
  predictSection: (
    text: string,
    targetSection: string
  ) => LocalSectionMatch | null;
}

function hashFnv1a(s: string): number {
  let h = 2166136261;
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
}

function extractFeatures(text: string): string[] {
  const clean = text
    .toLowerCase()
    .replace(/https?:\/\/(www\.)?/g, ' ')
    .replace(/[^a-z0-9]+/g, ' ')
    .trim();
  const words = clean.split(/\s+/).filter((w) => w.length >= 2);
  const feats: string[] = [];
  for (const w of words) {
    feats.push(`w:${w}`);
    if (w.length >= 4) {
      for (let i = 0; i <= w.length - 3; i++) {
        feats.push(`g:${w.slice(i, i + 3)}`);
      }
    }
  }
  return feats;
}

function embedLocal(text: string, idf: Map<string, number>): Float32Array {
  const vec = new Float32Array(DIM);
  for (const f of extractFeatures(text)) {
    const h = hashFnv1a(f);
    const idx = h & (DIM - 1);
    const sign = h >>> 31 === 0 ? 1 : -1;
    vec[idx] += sign * (idf.get(f) ?? 1);
  }
  let norm = 0;
  for (let i = 0; i < DIM; i++) norm += vec[i] * vec[i];
  norm = Math.sqrt(norm) || 1;
  for (let i = 0; i < DIM; i++) vec[i] /= norm;
  return vec;
}

function dot(a: Float32Array, b: Float32Array): number {
  let s = 0;
  for (let i = 0; i < DIM; i++) s += a[i] * b[i];
  return s;
}

export function buildLocalIndex(entries: ParsedEntry[]): LocalIndex {
  const db = new Database(':memory:');
  db.run(
    'CREATE VIRTUAL TABLE items USING fts5(idx UNINDEXED, title, section, description, tokenize="porter unicode61")'
  );
  const ins = db.prepare(
    'INSERT INTO items (idx, title, section, description) VALUES (?, ?, ?, ?)'
  );

  const df = new Map<string, number>();
  const rawTexts = entries.map((e, i) => {
    ins.run(i, e.title, e.section, `${e.description} ${e.host}`);
    const text = `${e.title} ${e.section} ${e.description}`;
    for (const f of new Set(extractFeatures(text))) {
      df.set(f, (df.get(f) ?? 0) + 1);
    }
    return text;
  });

  const n = Math.max(1, entries.length);
  const idf = new Map<string, number>();
  for (const [f, c] of df) idf.set(f, Math.log((n + 1) / (c + 1)) + 1);

  const bySec = new Map<string, Float32Array[]>();
  const itemVecs = rawTexts.map((t, i) => {
    const v = embedLocal(t, idf);
    const sec = entries[i].section;
    if (sec) {
      if (!bySec.has(sec)) bySec.set(sec, []);
      bySec.get(sec)?.push(v);
    }
    return v;
  });

  const centroids = new Map<string, Float32Array>();
  for (const [sec, list] of bySec) {
    const sum = new Float32Array(DIM);
    for (const v of list) for (let d = 0; d < DIM; d++) sum[d] += v[d];
    let norm = 0;
    for (let d = 0; d < DIM; d++) norm += sum[d] * sum[d];
    norm = Math.sqrt(norm) || 1;
    for (let d = 0; d < DIM; d++) sum[d] /= norm;
    centroids.set(sec, sum);
  }

  return {
    close: () => db.close(),
    findNearDuplicate: (entry: ParsedEntry): ParsedEntry | null => {
      const exact = entries.find(
        (e) =>
          e.urlKey === entry.urlKey ||
          e.title.toLowerCase() === entry.title.toLowerCase()
      );
      if (exact) return exact;
      const terms = entry.title
        .toLowerCase()
        .replace(/[^a-z0-9]+/g, ' ')
        .split(/\s+/)
        .filter((w) => w.length >= 3)
        .slice(0, 6);
      if (!terms.length) return null;
      const q = terms.join(' OR ');
      const rows = db
        .query(
          'SELECT idx FROM items WHERE items MATCH ? ORDER BY bm25(items) LIMIT 5'
        )
        .all(q) as Array<{ idx: number }>;
      const probe = embedLocal(`${entry.title} ${entry.description}`, idf);
      for (const r of rows) {
        if (dot(probe, itemVecs[r.idx]) >= 0.86) return entries[r.idx];
      }
      return null;
    },
    predictSection: (
      text: string,
      targetSection: string
    ): LocalSectionMatch | null => {
      if (centroids.size === 0) return null;
      const v = embedLocal(text, idf);
      let predictedSection = '';
      let predictedSim = -1;
      let targetSim: number | null = null;
      for (const [sec, c] of centroids) {
        const sim = dot(v, c);
        if (sim > predictedSim) {
          predictedSim = sim;
          predictedSection = sec;
        }
        if (sec.toLowerCase() === targetSection.toLowerCase()) targetSim = sim;
      }
      return { predictedSection, predictedSim, targetSim };
    }
  };
}
