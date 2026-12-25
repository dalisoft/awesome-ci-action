export function normalizeUrlKey(rawUrl: string): {
  cleanUrl: string;
  host: string;
  urlKey: string;
} {
  try {
    const u = new URL(rawUrl.trim());
    const host = u.hostname.toLowerCase().replace(/^www\./, '');
    const path = u.pathname.replace(/\/+$/, '').toLowerCase();
    return {
      cleanUrl: `${u.protocol}//${u.hostname}${u.pathname.replace(/\/+$/, '')}${u.search}`,
      host,
      urlKey: `${host}${path}`
    };
  } catch {
    const cleaned = rawUrl
      .trim()
      .toLowerCase()
      .replace(/^https?:\/\//, '')
      .replace(/^www\./, '')
      .replace(/\/+$/, '');
    return {
      cleanUrl: rawUrl.trim(),
      host: cleaned.split('/')[0] || '',
      urlKey: cleaned
    };
  }
}
