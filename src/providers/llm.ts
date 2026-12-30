export function getLlmBase(): string {
  const raw = (process.env.LLM_BASE_URL || '').trim().replace(/\/+$/, '');
  if (!raw) throw new Error('LLM_BASE_URL is required');
  return raw;
}

export function getLlmKey(): string {
  const key = (process.env.LLM_API_KEY || '').trim();
  if (!key) throw new Error('LLM_API_KEY is required');
  return key;
}

export function isNeonGateway(base: string): boolean {
  return base.includes('.neon.tech') || base.includes('neon');
}

export function sanitizeText(s: string, maxLen: number): string {
  let out = '';
  for (let i = 0; i < s.length && out.length < maxLen * 2; i++) {
    const code = s.charCodeAt(i);
    out += code < 32 || code === 127 ? ' ' : s[i];
  }
  return out.replace(/\s+/g, ' ').trim().slice(0, maxLen).toWellFormed();
}

export function toStringList(value: unknown): string[] {
  if (!Array.isArray(value)) return [];
  return value
    .filter((x): x is string => typeof x === 'string')
    .map((x) => sanitizeText(x, 400))
    .filter(Boolean);
}
