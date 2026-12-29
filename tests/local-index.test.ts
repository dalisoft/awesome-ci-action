import { describe, expect, test } from 'bun:test';
import { parseReadmeEntries } from '../src/checks/diff.ts';
import { buildLocalIndex } from '../src/checks/local-index.ts';

describe('local ephemeral SQLite + model-free TF-IDF index', () => {
  const md = [
    '## VPS',
    '| [Hetzner](https://hetzner.com) | Cloud VPS Linux servers €4/m | No |',
    '| [DigitalOcean](https://digitalocean.com) | Cloud VPS droplets $4/m | No |',
    '## GPU Cloud',
    '| [RunPod](https://runpod.io) | Rent H100 A100 GPU cloud instances | No |',
    '| [Lambda Labs](https://lambdalabs.com) | On-demand NVIDIA GPU cloud training | No |'
  ].join('\n');

  test('predicts section locally without any model or network call', () => {
    const idx = buildLocalIndex(parseReadmeEntries(md));
    try {
      const m = idx.predictSection(
        'Runcrate NVIDIA H100 GPU cloud instances for AI training',
        'VPS'
      );
      expect(m?.predictedSection).toBe('GPU Cloud');
    } finally {
      idx.close();
    }
  });

  test('detects exact and near duplicates via in-memory SQLite FTS5 + cosine', () => {
    const idx = buildLocalIndex(parseReadmeEntries(md));
    try {
      const exact = idx.findNearDuplicate({
        description: 'VPS',
        host: 'hetzner.com',
        rawLine: '',
        section: 'VPS',
        title: 'Hetzner Cloud',
        url: 'https://hetzner.com',
        urlKey: 'hetzner.com'
      });
      expect(exact?.title).toBe('Hetzner');

      const fresh = idx.findNearDuplicate({
        description: 'Managed PostgreSQL serverless database',
        host: 'neon.tech',
        rawLine: '',
        section: 'Databases',
        title: 'Neon',
        url: 'https://neon.tech',
        urlKey: 'neon.tech'
      });
      expect(fresh).toBeNull();
    } finally {
      idx.close();
    }
  });
});
