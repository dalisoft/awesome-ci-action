#!/usr/bin/env bun
import { readFileSync } from 'node:fs';
import { parseReadmeEntries } from '../checks/diff.ts';
import { loadConfig } from '../config/load.ts';
import { normalizeUrlKey } from '../config/url-key.ts';
import { connectDb, runMigrations, toVectorLiteral } from '../db/client.ts';
import { ghApi } from '../github/api.ts';
import { embedTexts } from '../providers/embed.ts';
import { arg, getGhToken } from './env.ts';

const repo = arg('repo') || process.env.GITHUB_REPOSITORY;
const sql = connectDb();
if (!repo || !sql) {
  console.error('Required: --repo=owner/name and DATABASE_URL');
  process.exit(1);
}

const cfg = loadConfig(arg('config') || '.github/awesome-audit.yml');
const token = getGhToken();

try {
  await runMigrations(sql);
  const parsed = parseReadmeEntries(
    readFileSync(arg('readme') || 'README.md', 'utf8'),
    cfg.ignored_sections
  );

  for (const it of parsed) {
    const status = /[❌⛔🛑]/u.test(it.rawLine) ? 'bad_status' : 'active';
    await sql`
      INSERT INTO awesome_items (repo, url_key, url, host, title, description, section, status, source_ref, updated_at)
      VALUES (${repo}, ${it.urlKey}, ${it.url}, ${it.host}, ${it.title}, ${it.description}, ${it.section}, ${status}, 'README.md', NOW())
      ON CONFLICT (repo, url_key) DO UPDATE SET
        url = EXCLUDED.url, title = EXCLUDED.title, description = EXCLUDED.description,
        section = EXCLUDED.section, status = EXCLUDED.status, updated_at = NOW()
    `;
  }

  if (token) {
    const closed = await ghApi<
      Array<{
        body: string | null;
        merged_at: string | null;
        number: number;
        title: string;
      }>
    >(`repos/${repo}/pulls?state=closed&per_page=100`, token).catch(() => []);
    for (const pr of closed) {
      if (pr.merged_at) continue;
      for (const u of new Set(
        (pr.body || '').match(/https?:\/\/[^\s)>"']+/g) || []
      )) {
        const { cleanUrl, host, urlKey } = normalizeUrlKey(u);
        if (
          !host ||
          cfg.blocked_hosts.includes(host) ||
          (host === 'github.com' && urlKey.includes(repo.toLowerCase()))
        )
          continue;
        await sql`
          INSERT INTO awesome_items (repo, url_key, url, host, title, description, section, status, source_ref, updated_at)
          VALUES (${repo}, ${urlKey}, ${cleanUrl}, ${host}, ${pr.title.slice(0, 140)}, '', '', 'rejected_pr', ${`PR #${pr.number}`}, NOW())
          ON CONFLICT (repo, url_key) DO NOTHING
        `;
      }
    }
  }

  const missing = (await sql`
    SELECT id, title, description, section, url
    FROM awesome_items
    WHERE repo = ${repo} AND status = 'active' AND embedding IS NULL
  `) as Array<{
    description: string;
    id: number;
    section: string;
    title: string;
    url: string;
  }>;
  if (
    missing.length > 0 &&
    process.env.LLM_BASE_URL &&
    process.env.LLM_API_KEY
  ) {
    for (let i = 0; i < missing.length; i += 32) {
      const batch = missing.slice(i, i + 32);
      const vecs = await embedTexts(
        batch.map(
          (r) => `${r.title} (${r.section}): ${r.description || r.url}`
        ),
        cfg.models.embed,
        'document'
      );
      for (let j = 0; j < batch.length; j++) {
        await sql`UPDATE awesome_items SET embedding = ${toVectorLiteral(vecs[j])}::halfvec WHERE id = ${batch[j].id}`;
      }
    }
  }

  await sql`DELETE FROM section_centroids WHERE repo = ${repo}`;
  await sql`
    INSERT INTO section_centroids (repo, section, item_count, centroid, updated_at)
    SELECT repo, section, COUNT(*)::int, AVG(embedding), NOW()
    FROM awesome_items
    WHERE repo = ${repo} AND status = 'active' AND section <> '' AND embedding IS NOT NULL
    GROUP BY repo, section
  `;
  console.log(`[sync] Synced ${parsed.length} items for ${repo}.`);
} finally {
  await sql.close();
}
