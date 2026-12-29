const ALLOWED_BADGES = new Set(['⚠️', '⚠', '⛔️', '⛔', '❌', '🛑', '💲']);

export function extractStatusLegend(markdown: string): string {
  const lines = markdown.split(/\r?\n/);
  const start = lines.findIndex((l) => /^##\s+Status\s*$/i.test(l.trim()));
  if (start === -1) return '';
  const out: string[] = [];
  for (let i = start + 1; i < lines.length; i++) {
    const line = lines[i].trim();
    if (/^#{1,6}\s+/.test(line)) break;
    if (line.startsWith('- ')) out.push(line);
  }
  return out.join('\n');
}

export function normalizeSuggestedBadge(
  badge: string | null | undefined,
  legend: string
): string | null {
  const clean = (badge || '').trim();
  if (!clean || clean.includes('✅') || !ALLOWED_BADGES.has(clean)) return null;
  if (legend && !legend.includes(clean.replace(/\uFE0F$/, ''))) return null;
  return clean;
}

export function applyStatusBadge(
  rawLine: string,
  badge: string
): string | null {
  const base = badge.replace(/\uFE0F$/, '');
  if (!rawLine || rawLine.includes(base)) return null;
  const linkMatch = rawLine.match(/(\[[^\]]+\](?:\([^)]+\)|\[[^\]]+\]))/);
  if (!linkMatch) return null;
  return rawLine.replace(linkMatch[1], `${linkMatch[1]} ${badge}`);
}
