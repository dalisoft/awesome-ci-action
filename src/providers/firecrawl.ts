export interface FirecrawlResult {
  alive: boolean;
  finalUrl: string;
  httpStatus: number;
  mainMarkdown: string;
  mainScreenshot?: string;
  pricingMarkdown: string;
  pricingScreenshot?: string;
  pricingUrl: string;
}

interface ScrapeApiData {
  data?: {
    links?: unknown[];
    markdown?: string;
    metadata?: { sourceURL?: string; statusCode?: number };
    screenshot?: string;
  };
}

async function scrapePage(url: string, apiKey: string) {
  const res = await fetch('https://api.firecrawl.dev/v1/scrape', {
    body: JSON.stringify({
      formats: ['markdown', 'screenshot', 'links'],
      onlyMainContent: true,
      timeout: 20000,
      url
    }),
    headers: {
      Authorization: `Bearer ${apiKey}`,
      'Content-Type': 'application/json'
    },
    method: 'POST',
    signal: AbortSignal.timeout(30000)
  });
  if (!res.ok) return null;
  const d = ((await res.json()) as ScrapeApiData).data;
  if (!d) return null;
  return {
    links: Array.isArray(d.links) ? d.links.map(String) : [],
    markdown: String(d.markdown || ''),
    screenshot: typeof d.screenshot === 'string' ? d.screenshot : undefined,
    sourceURL: String(d.metadata?.sourceURL || url),
    statusCode: Number(d.metadata?.statusCode || 200)
  };
}

async function fetchPlainText(url: string): Promise<{
  alive: boolean;
  finalUrl: string;
  httpStatus: number;
  text: string;
}> {
  try {
    const res = await fetch(url, {
      headers: {
        'User-Agent': 'Mozilla/5.0 (compatible; AwesomeAuditBot/1.0)'
      },
      redirect: 'follow',
      signal: AbortSignal.timeout(12000)
    });
    const text = (await res.text())
      .replace(/<script[\s\S]*?<\/script>/gi, ' ')
      .replace(/<style[\s\S]*?<\/style>/gi, ' ')
      .replace(/<[^>]+>/g, ' ')
      .replace(/\s+/g, ' ')
      .trim()
      .slice(0, 6000);
    return {
      alive: res.status >= 200 && res.status < 400 && text.length > 80,
      finalUrl: res.url || url,
      httpStatus: res.status,
      text
    };
  } catch {
    return { alive: false, finalUrl: url, httpStatus: 0, text: '' };
  }
}

async function plainFetch(
  url: string,
  hintPricingUrl?: string
): Promise<FirecrawlResult> {
  const main = await fetchPlainText(url);
  let pricingUrl = '';
  let pricingMarkdown = '';
  if (main.alive && hintPricingUrl && hintPricingUrl !== url) {
    const p = await fetchPlainText(hintPricingUrl);
    if (p.alive) {
      pricingUrl = p.finalUrl;
      pricingMarkdown = p.text.slice(0, 5000);
    }
  }
  return {
    alive: main.alive,
    finalUrl: main.finalUrl,
    httpStatus: main.httpStatus,
    mainMarkdown: main.text,
    pricingMarkdown,
    pricingUrl
  };
}

export async function inspectWebPages(
  url: string,
  hintPricingUrl?: string
): Promise<FirecrawlResult> {
  const fcKey = (process.env.FIRECRAWL_API_KEY || '').trim();
  if (!fcKey) return plainFetch(url, hintPricingUrl);
  const main = await scrapePage(url, fcKey);
  if (!main) return plainFetch(url, hintPricingUrl);

  const alive =
    main.statusCode >= 200 &&
    main.statusCode < 400 &&
    main.markdown.trim().length > 60;
  let pricingUrl = '';
  let pricingMarkdown = '';
  let pricingScreenshot: string | undefined;

  if (alive && !url.includes('github.com')) {
    const host = new URL(main.sourceURL || url).hostname;
    const found =
      hintPricingUrl && hintPricingUrl !== url
        ? hintPricingUrl
        : main.links.find((l) => {
            try {
              const u = new URL(l, main.sourceURL);
              return (
                u.hostname === host &&
                /\/(pricing|plans|billing)(\/|$)/i.test(u.pathname)
              );
            } catch {
              return false;
            }
          });
    if (found) {
      const p = await scrapePage(found, fcKey);
      if (
        p &&
        p.statusCode >= 200 &&
        p.statusCode < 400 &&
        p.markdown.trim().length > 40
      ) {
        pricingUrl = found;
        pricingMarkdown = p.markdown.slice(0, 5000);
        pricingScreenshot = p.screenshot;
      }
    }
  }

  return {
    alive,
    finalUrl: main.sourceURL,
    httpStatus: main.statusCode,
    mainMarkdown: main.markdown.slice(0, 6000),
    mainScreenshot: main.screenshot,
    pricingMarkdown,
    pricingScreenshot,
    pricingUrl
  };
}
