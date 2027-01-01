import type { AuditConfig } from '../config/defaults.ts';
import type { FirecrawlResult } from './firecrawl.ts';
import { getLlmBase, getLlmKey, toStringList } from './llm.ts';
import { buildVisionPrompt, type VisionEntryInput } from './vision-prompt.ts';

export interface VlmAuditResult {
  alive: boolean;
  fit_score?: number | null;
  has_free_tier: boolean;
  has_public_pricing?: boolean;
  is_english?: boolean;
  is_open_source: boolean;
  is_real_product: boolean;
  is_self_serve?: boolean;
  notes?: string[];
  price_matches_table?: boolean | null;
  pricing_model: 'free_oss' | 'freemium' | 'paid_only' | 'unknown' | 'waitlist';
  red_flags: string[];
  review_comment?: string;
  suggested_status_badge?: string | null;
  summary: string;
  ui_quality: 'high' | 'low' | 'medium' | 'n/a';
}

export async function visionAudit(
  cfg: AuditConfig,
  repo: string,
  entry: VisionEntryInput,
  web: FirecrawlResult
): Promise<VlmAuditResult | null> {
  const base = getLlmBase();
  const endpoint = base.endsWith('/v1')
    ? `${base}/chat/completions`
    : `${base}/v1/chat/completions`;
  const promptText = buildVisionPrompt(cfg, repo, entry, web);

  const content: Array<Record<string, unknown>> = [
    { text: promptText, type: 'text' }
  ];
  if (web.mainScreenshot)
    content.push({ image_url: { url: web.mainScreenshot }, type: 'image_url' });
  if (web.pricingScreenshot)
    content.push({
      image_url: { url: web.pricingScreenshot },
      type: 'image_url'
    });

  const body: Record<string, unknown> = {
    max_tokens: 8192,
    messages: [{ content, role: 'user' }],
    model: cfg.models.vision,
    response_format: { type: 'json_object' }
  };
  const effort = cfg.models.vision_reasoning_effort;
  if (effort) {
    body.reasoning_effort = effort;
  } else if (!/^(gpt-[56]|o[134])/i.test(cfg.models.vision)) {
    body.temperature = 0;
  }

  const res = await fetch(endpoint, {
    body: JSON.stringify(body),
    headers: {
      Authorization: `Bearer ${getLlmKey()}`,
      'Content-Type': 'application/json'
    },
    method: 'POST',
    signal: AbortSignal.timeout(45000)
  });
  if (!res.ok) return null;
  const data = (await res.json()) as {
    choices?: Array<{
      message?: { content?: string | Array<string | { text?: string }> };
    }>;
  };
  const raw = data.choices?.[0]?.message?.content;
  const text = Array.isArray(raw)
    ? raw.map((x) => (typeof x === 'string' ? x : x?.text || '')).join('\n')
    : String(raw || '');
  const match = text.match(/\{[\s\S]*\}/);
  if (!match) return null;
  try {
    const parsed = JSON.parse(match[0]) as VlmAuditResult;
    parsed.notes = toStringList(parsed.notes);
    parsed.red_flags = toStringList(parsed.red_flags);
    if (typeof parsed.fit_score === 'number') {
      const s = parsed.fit_score > 1 ? parsed.fit_score / 10 : parsed.fit_score;
      parsed.fit_score = Math.max(0, Math.min(1, Number(s.toFixed(4))));
    }
    return parsed;
  } catch {
    return null;
  }
}
