#!/usr/bin/env bun
import { connectDb } from '../db/client.ts';
import { ghApi } from '../github/api.ts';
import { arg, getGhToken } from './env.ts';

const repo = arg('repo');
const token = getGhToken();
const sql = connectDb();
if (!sql) {
  console.error('DATABASE_URL is required.');
  process.exit(1);
}

try {
  if (token) {
    const pending = repo
      ? await sql`SELECT DISTINCT repo, pr_number FROM pr_audits WHERE repo = ${repo} AND actual_outcome IS NULL`
      : await sql`SELECT DISTINCT repo, pr_number FROM pr_audits WHERE actual_outcome IS NULL`;
    for (const row of pending) {
      const pr = await ghApi<{ merged_at: string | null; state: string }>(
        `repos/${row.repo}/pulls/${row.pr_number}`,
        token
      ).catch(() => null);
      if (pr?.state === 'closed') {
        const outcome = pr.merged_at ? 'merged' : 'closed_unmerged';
        await sql`UPDATE pr_audits SET actual_outcome = ${outcome}, outcome_synced_at = NOW() WHERE repo = ${row.repo} AND pr_number = ${row.pr_number}`;
      }
    }
  }

  const stats = repo
    ? await sql`
        WITH latest AS (SELECT DISTINCT ON (repo, pr_number) * FROM pr_audits WHERE repo = ${repo} AND actual_outcome IS NOT NULL ORDER BY repo, pr_number, created_at DESC)
        SELECT verdict, COUNT(*)::int AS total, COUNT(*) FILTER (WHERE actual_outcome = 'merged')::int AS merged, COUNT(*) FILTER (WHERE actual_outcome = 'closed_unmerged')::int AS closed
        FROM latest GROUP BY verdict ORDER BY verdict`
    : await sql`
        WITH latest AS (SELECT DISTINCT ON (repo, pr_number) * FROM pr_audits WHERE actual_outcome IS NOT NULL ORDER BY repo, pr_number, created_at DESC)
        SELECT verdict, COUNT(*)::int AS total, COUNT(*) FILTER (WHERE actual_outcome = 'merged')::int AS merged, COUNT(*) FILTER (WHERE actual_outcome = 'closed_unmerged')::int AS closed
        FROM latest GROUP BY verdict ORDER BY verdict`;

  let totalClosed = 0;
  let autoTotal = 0;
  let autoMerged = 0;
  console.log(`\n=== CALIBRATION (${repo || 'ALL'}) ===`);
  for (const r of stats) {
    totalClosed += r.total;
    if (r.verdict === 'AUTO_MERGE') {
      autoTotal = r.total;
      autoMerged = r.merged;
    }
    const rate = r.total ? ((r.merged / r.total) * 100).toFixed(1) : '0.0';
    console.log(
      `${String(r.verdict).padEnd(14)} | total=${r.total} merged=${r.merged} closed=${r.closed} (${rate}%)`
    );
  }
  const precision = autoTotal > 0 ? (autoMerged / autoTotal) * 100 : 0;
  console.log(
    `Closed PRs: ${totalClosed}/100 | AUTO_MERGE precision: ${precision.toFixed(1)}%`
  );
} finally {
  await sql.close();
}
