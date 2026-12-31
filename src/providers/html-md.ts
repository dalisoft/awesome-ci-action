const NOISE_TAGS_RE =
  /<(script|style|noscript|svg|iframe|nav|footer|aside|template|canvas|audio|video)\b[\s\S]*?<\/\1>/gi;

const ENTITIES: Record<string, string> = {
  '&amp;': '&',
  '&euro;': '€',
  '&gt;': '>',
  '&lt;': '<',
  '&mdash;': '—',
  '&nbsp;': ' ',
  '&ndash;': '–',
  '&pound;': '£',
  '&quot;': '"'
};

function decodeEntities(s: string): string {
  return s
    .replace(
      /&(amp|euro|gt|lt|mdash|nbsp|ndash|pound|quot);/gi,
      (m) => ENTITIES[m.toLowerCase()] ?? m
    )
    .replace(/&#(\d+);/g, (_, n) => String.fromCharCode(Number(n)))
    .replace(/&#x([0-9a-f]+);/gi, (_, h) =>
      String.fromCharCode(Number.parseInt(h, 16))
    );
}

export function htmlToMarkdown(html: string, maxLen = 8000): string {
  const main = html.match(/<main\b[^>]*>([\s\S]*?)<\/main>/i)?.[1] ?? html;
  const cleaned = main
    .replace(/<!--[\s\S]*?-->/g, ' ')
    .replace(NOISE_TAGS_RE, ' ')
    .replace(/<h([1-4])\b[^>]*>([\s\S]*?)<\/h\1>/gi, (_, lvl, inner) => {
      return `\n${'#'.repeat(Number(lvl))} ${inner.replace(/<[^>]+>/g, ' ').trim()}\n`;
    })
    .replace(
      /<a\b[^>]*href=["']([^"'#][^"']*)["'][^>]*>([\s\S]*?)<\/a>/gi,
      (_, href, inner) => {
        const label = inner
          .replace(/<[^>]+>/g, ' ')
          .replace(/\s+/g, ' ')
          .trim();
        return label ? `[${label}](${href})` : '';
      }
    )
    .replace(/<tr\b[^>]*>([\s\S]*?)<\/tr>/gi, (_, row) => {
      const cells = [
        ...row.matchAll(/<t[dh]\b[^>]*>([\s\S]*?)<\/t[dh]>/gi)
      ].map((m) =>
        m[1]
          .replace(/<[^>]+>/g, ' ')
          .replace(/\s+/g, ' ')
          .trim()
      );
      return cells.length ? `\n| ${cells.join(' | ')} |` : '';
    })
    .replace(/<li\b[^>]*>([\s\S]*?)<\/li>/gi, (_, inner) => {
      const text = inner
        .replace(/<[^>]+>/g, ' ')
        .replace(/\s+/g, ' ')
        .trim();
      return text ? `\n- ${text}` : '';
    })
    .replace(/<(br|hr)\s*\/?>/gi, '\n')
    .replace(/<\/(p|div|section|article|header|table|ul|ol)>/gi, '\n')
    .replace(/<[^>]+>/g, ' ');

  return decodeEntities(cleaned)
    .replace(/[ \t]+\n/g, '\n')
    .replace(/\n[ \t]+/g, '\n')
    .replace(/[ \t]{2,}/g, ' ')
    .replace(/\n{3,}/g, '\n\n')
    .trim()
    .slice(0, maxLen);
}
