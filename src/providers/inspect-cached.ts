import type { ParsedEntry } from '../checks/diff.ts';
import {
  extractGitHubRepo,
  fetchDomainAgeDays,
  fetchGitHubProjectInfo,
  fetchGitHubReadme
} from '../checks/project.ts';
import type { AuditConfig } from '../config/defaults.ts';
import { getCachedUrl, saveCachedUrl } from '../db/cache.ts';
import type { DbClient } from '../db/client.ts';
import { inspectWebPages } from './firecrawl.ts';
import { type VlmAuditResult, visionAudit } from './vision.ts';

export interface InspectedEntry {
  alive: boolean;
  httpStatus: number;
  mainMd: string;
  projectAgeDays: number | null;
  vlm: VlmAuditResult | null;
}

export async function inspectEntryWithCache(
  sql: DbClient | null,
  cfg: AuditConfig,
  repo: string,
  entry: ParsedEntry,
  token: string,
  author?: string,
  resolvedSinceLastReview?: string[],
  statusLegend?: string
): Promise<InspectedEntry> {
  const cached = sql ? await getCachedUrl(sql, entry.urlKey, 14) : null;
  if (cached) {
    const projectAgeDays = cached.gh_created_at
      ? Math.floor(
          (Date.now() - new Date(cached.gh_created_at).getTime()) / 86400000
        )
      : cached.domain_age_days;
    return {
      alive: cached.alive,
      httpStatus: cached.http_status,
      mainMd: cached.main_markdown,
      projectAgeDays,
      vlm: (cached.vlm_json as unknown as VlmAuditResult) || null
    };
  }

  const ghRepo = extractGitHubRepo(entry.url);
  const [ghRes, ghReadme, rdapDays] = await Promise.all([
    ghRepo ? fetchGitHubProjectInfo(ghRepo, token) : Promise.resolve(null),
    ghRepo ? fetchGitHubReadme(ghRepo, token) : Promise.resolve(''),
    ghRepo ? Promise.resolve(null) : fetchDomainAgeDays(entry.host)
  ]);
  const webRes =
    ghRepo && ghReadme.length > 60
      ? {
          alive: true,
          finalUrl: entry.url,
          httpStatus: 200,
          mainMarkdown: ghReadme,
          pricingMarkdown: '',
          pricingUrl: ''
        }
      : await inspectWebPages(entry.url, entry.pricingUrl);

  let vlm: VlmAuditResult | null = null;
  if (webRes.alive && process.env.LLM_BASE_URL && process.env.LLM_API_KEY) {
    vlm = await visionAudit(
      cfg,
      repo,
      { ...entry, author, resolvedSinceLastReview, statusLegend },
      webRes
    );
  }

  if (sql) {
    await saveCachedUrl(sql, {
      alive: webRes.alive,
      domain_age_days: rdapDays,
      final_url: webRes.finalUrl,
      gh_archived: ghRes?.archived ?? null,
      gh_created_at: ghRes?.createdAt ?? null,
      gh_pushed_at: ghRes?.pushedAt ?? null,
      gh_repo: ghRepo,
      gh_stars: ghRes?.stars ?? null,
      http_status: webRes.httpStatus,
      main_markdown: webRes.mainMarkdown,
      pricing_markdown: webRes.pricingMarkdown,
      pricing_url: webRes.pricingUrl,
      url: entry.url,
      url_key: entry.urlKey,
      vlm_json: vlm as unknown as Record<string, unknown> | null
    });
  }

  return {
    alive: webRes.alive,
    httpStatus: webRes.httpStatus,
    mainMd: webRes.mainMarkdown,
    projectAgeDays: ghRes ? ghRes.ageDays : rdapDays,
    vlm
  };
}
