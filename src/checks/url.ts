import { normalizeUrlKey } from '../config/url-key.ts';
import type { ParsedEntry } from './diff.ts';
import type { CheckItem } from './pr.ts';

const TRACKING_PARAMS = [
  'utm_source',
  'utm_medium',
  'utm_campaign',
  'utm_term',
  'utm_content',
  'ref',
  'fbclid',
  'gclid'
];
const SHORTENERS = new Set([
  'bit.ly',
  'tinyurl.com',
  't.co',
  'goo.gl',
  'ow.ly',
  'is.gd',
  'buff.ly',
  'rb.gy'
]);

export function checkUrlHygiene(
  entry: ParsedEntry,
  blockedHosts: string[]
): CheckItem {
  let parsed: URL | null = null;
  try {
    parsed = new URL(entry.url);
  } catch {
    parsed = null;
  }

  const issues = [
    parsed?.protocol !== 'https:' ? 'Must use `https://`' : '',
    parsed && TRACKING_PARAMS.some((p) => parsed?.searchParams.has(p))
      ? 'Contains tracking query params (`utm_*` / `ref`)'
      : '',
    SHORTENERS.has(entry.host)
      ? `URL shortener \`${entry.host}\` not allowed`
      : '',
    blockedHosts.includes(entry.host) ? `Blocked host \`${entry.host}\`` : ''
  ].filter(Boolean);

  return {
    detail: issues.join('; ') || `Clean HTTPS URL (\`${entry.host}\`)`,
    fixHint:
      'Use a direct `https://` homepage or GitHub URL without tracking parameters.',
    id: 'url_hygiene',
    label: 'URL Rules (HTTPS, clean, non-blocked)',
    ok: issues.length === 0
  };
}

export async function resolveFinalUrl(url: string): Promise<{
  finalUrl: string;
  host: string;
  urlKey: string;
} | null> {
  try {
    const res = await fetch(url, {
      headers: {
        'User-Agent': 'Mozilla/5.0 (compatible; AwesomeAuditBot/1.0)'
      },
      method: 'HEAD',
      redirect: 'follow',
      signal: AbortSignal.timeout(6000)
    });
    const finalUrl = res.url || url;
    const { cleanUrl, host, urlKey } = normalizeUrlKey(finalUrl);
    return { finalUrl: cleanUrl, host, urlKey };
  } catch {
    return null;
  }
}
