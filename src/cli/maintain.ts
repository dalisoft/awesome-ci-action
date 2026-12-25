#!/usr/bin/env bun
import { connectDb } from '../db/client.ts';
import { arg } from './env.ts';

const ttlDays = Number(arg('cache-ttl-days') || 30);
const tables = [
  'awesome_items',
  'section_centroids',
  'url_cache',
  'pr_audits'
] as const;

const sql = connectDb();
if (!sql) {
  console.error('DATABASE_URL is not set.');
  process.exit(1);
}

try {
  const purged = (await sql`
    DELETE FROM url_cache
    WHERE fetched_at < NOW() - (${ttlDays}::text || ' days')::interval
    RETURNING url_key
  `) as Array<{ url_key: string }>;
  console.log(
    `[maintain] Purged ${purged.length} expired url_cache rows (> ${ttlDays}d).`
  );

  for (const tbl of tables) {
    await sql.unsafe(`VACUUM (ANALYZE) ${tbl}`);
  }
  console.log(
    `[maintain] VACUUM (ANALYZE) completed on ${tables.length} tables.`
  );

  const stats = (await sql`
    SELECT relname AS name,
           pg_size_pretty(pg_total_relation_size(relid)) AS total_size,
           pg_size_pretty(pg_indexes_size(relid)) AS index_size,
           n_live_tup::int AS live,
           n_dead_tup::int AS dead
    FROM pg_stat_user_tables
    WHERE schemaname = 'public'
    ORDER BY pg_total_relation_size(relid) DESC
  `) as Array<{
    dead: number;
    index_size: string;
    live: number;
    name: string;
    total_size: string;
  }>;

  console.log('\nTable              | Total   | Indexes |  Live | Dead');
  console.log('-------------------+---------+---------+-------+-----');
  for (const s of stats) {
    console.log(
      `${s.name.padEnd(18)} | ${s.total_size.padStart(7)} | ${s.index_size.padStart(7)} | ${String(s.live).padStart(5)} | ${String(s.dead).padStart(4)}`
    );
  }
} finally {
  await sql.close();
}
