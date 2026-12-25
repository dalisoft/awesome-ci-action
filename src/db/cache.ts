import type { DbClient } from './client.ts';

export interface CachedUrlData {
  alive: boolean;
  domain_age_days: number | null;
  final_url: string;
  gh_archived: boolean | null;
  gh_created_at: string | null;
  gh_pushed_at: string | null;
  gh_repo: string | null;
  gh_stars: number | null;
  http_status: number;
  main_markdown: string;
  pricing_markdown: string;
  pricing_url: string;
  url: string;
  url_key: string;
  vlm_json: Record<string, unknown> | null;
}

export async function getCachedUrl(
  sql: DbClient,
  urlKey: string,
  ttlDays = 14
): Promise<CachedUrlData | null> {
  const rows = await sql`
    SELECT *
    FROM url_cache
    WHERE url_key = ${urlKey}
      AND fetched_at > NOW() - (${ttlDays}::text || ' days')::interval
    LIMIT 1
  `;
  return rows.length > 0 ? (rows[0] as unknown as CachedUrlData) : null;
}

export async function saveCachedUrl(
  sql: DbClient,
  d: CachedUrlData
): Promise<void> {
  const vlm = d.vlm_json ? JSON.stringify(d.vlm_json) : null;
  await sql`
    INSERT INTO url_cache (
      url_key, url, final_url, http_status, alive, domain_age_days,
      gh_repo, gh_stars, gh_archived, gh_created_at, gh_pushed_at,
      main_markdown, pricing_url, pricing_markdown, vlm_json, fetched_at
    ) VALUES (
      ${d.url_key}, ${d.url}, ${d.final_url}, ${d.http_status}, ${d.alive}, ${d.domain_age_days},
      ${d.gh_repo}, ${d.gh_stars}, ${d.gh_archived}, ${d.gh_created_at}, ${d.gh_pushed_at},
      ${d.main_markdown}, ${d.pricing_url}, ${d.pricing_markdown}, ${vlm}::jsonb, NOW()
    )
    ON CONFLICT (url_key) DO UPDATE SET
      final_url = EXCLUDED.final_url,
      http_status = EXCLUDED.http_status,
      alive = EXCLUDED.alive,
      domain_age_days = EXCLUDED.domain_age_days,
      gh_repo = EXCLUDED.gh_repo,
      gh_stars = EXCLUDED.gh_stars,
      gh_archived = EXCLUDED.gh_archived,
      gh_created_at = EXCLUDED.gh_created_at,
      gh_pushed_at = EXCLUDED.gh_pushed_at,
      main_markdown = EXCLUDED.main_markdown,
      pricing_url = EXCLUDED.pricing_url,
      pricing_markdown = EXCLUDED.pricing_markdown,
      vlm_json = EXCLUDED.vlm_json,
      fetched_at = NOW()
  `;
}
