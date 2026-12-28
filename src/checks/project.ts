import { ghApi } from '../github/api.ts';

export interface GitHubProjectInfo {
  ageDays: number;
  archived: boolean;
  createdAt: string;
  description: string;
  pushedAt: string;
  stars: number;
}

export function extractGitHubRepo(url: string): string | null {
  try {
    const u = new URL(url);
    if (u.hostname.toLowerCase().replace(/^www\./, '') !== 'github.com')
      return null;
    const parts = u.pathname.split('/').filter(Boolean);
    return parts.length >= 2
      ? `${parts[0]}/${parts[1].replace(/\.git$/, '')}`
      : null;
  } catch {
    return null;
  }
}

export async function fetchGitHubProjectInfo(
  ghRepo: string,
  token: string
): Promise<GitHubProjectInfo | null> {
  try {
    const r = await ghApi<{
      archived: boolean;
      created_at: string;
      description: string | null;
      pushed_at: string;
      stargazers_count: number;
    }>(`repos/${ghRepo}`, token);
    return {
      ageDays: Math.floor(
        (Date.now() - new Date(r.created_at).getTime()) / 86400000
      ),
      archived: Boolean(r.archived),
      createdAt: r.created_at,
      description: r.description || '',
      pushedAt: r.pushed_at,
      stars: r.stargazers_count || 0
    };
  } catch {
    return null;
  }
}

export async function fetchGitHubReadme(
  ghRepo: string,
  token: string
): Promise<string> {
  try {
    const r = await ghApi<{ content?: string; encoding?: string }>(
      `repos/${ghRepo}/readme`,
      token
    );
    if (!r.content) return '';
    const decoded =
      r.encoding === 'base64'
        ? Buffer.from(r.content.replace(/\s+/g, ''), 'base64').toString('utf8')
        : r.content;
    return decoded.trim().slice(0, 6000);
  } catch {
    return '';
  }
}

export async function fetchDomainAgeDays(host: string): Promise<number | null> {
  const parts = host.toLowerCase().split('.').filter(Boolean);
  if (parts.length < 2) return null;
  const domain = parts.slice(-2).join('.');
  try {
    const res = await fetch(
      `https://rdap.org/domain/${encodeURIComponent(domain)}`,
      {
        headers: { Accept: 'application/rdap+json' },
        signal: AbortSignal.timeout(8000)
      }
    );
    if (!res.ok) return null;
    const data = (await res.json()) as {
      events?: Array<{ eventAction?: string; eventDate?: string }>;
    };
    const reg = data.events?.find(
      (e) => e.eventAction === 'registration' && e.eventDate
    );
    if (!reg?.eventDate) return null;
    const days = Math.floor(
      (Date.now() - new Date(reg.eventDate).getTime()) / 86400000
    );
    return Number.isFinite(days) && days >= 0 ? days : null;
  } catch {
    return null;
  }
}
