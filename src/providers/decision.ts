import type { AuditConfig } from '../config/defaults.ts';
import { getLlmBase, getLlmKey, isNeonGateway, sanitizeText } from './llm.ts';

interface DecisionResponse {
  answers?: {
    fit?: {
      noul?: number;
      probabilities?: { true?: number; YES?: number };
    };
  };
}

interface DecisionQueryOpts {
  base: string;
  cfg: AuditConfig;
  key: string;
  model: string;
  repo: string;
  stateText: string;
  zdr?: boolean;
}

export async function queryDecisionModel(
  opts: DecisionQueryOpts
): Promise<number | null> {
  const neon = isNeonGateway(opts.base);
  const root = opts.base.replace(/\/v1$/, '');
  const endpoint = neon
    ? `${root}/typesafe/v1/systemone`
    : `${root}/v1/decisions`;

  const useNoul =
    neon ||
    opts.model.includes('jev') ||
    opts.model.includes('gemini-decision') ||
    opts.model.includes('d1.3');

  const extra = opts.cfg.criteria.extra_rules?.length
    ? ` ${opts.cfg.criteria.extra_rules.join(' ')}`
    : '';
  const includeText = `${opts.cfg.criteria.include.trim()}${extra}`;

  const question = useNoul
    ? {
        criteria: {
          false: opts.cfg.criteria.exclude,
          true: includeText
        },
        instructions: `Does this project belong in ${opts.repo}?`,
        type: 'noul'
      }
    : {
        criteria: {
          NO: opts.cfg.criteria.exclude,
          YES: includeText
        },
        description: `Does this project belong in ${opts.repo}?`,
        type: 'choice'
      };

  const payload: Record<string, unknown> = {
    model: opts.model,
    questions: { fit: question },
    state: sanitizeText(opts.stateText, 1200)
  };
  if (opts.zdr || opts.base.includes('openrouter.ai')) {
    payload.provider = { data_collection: 'deny', zdr: true };
  }

  const res = await fetch(endpoint, {
    body: JSON.stringify(payload),
    headers: {
      Authorization: `Bearer ${opts.key}`,
      'Content-Type': 'application/json'
    },
    method: 'POST',
    signal: AbortSignal.timeout(20000)
  });
  if (!res.ok) return null;
  const ans = ((await res.json()) as DecisionResponse).answers?.fit;
  return (
    ans?.noul ?? ans?.probabilities?.YES ?? ans?.probabilities?.true ?? null
  );
}

export async function decisionFitScore(
  cfg: AuditConfig,
  repo: string,
  stateText: string
): Promise<number | null> {
  return queryDecisionModel({
    base: getLlmBase(),
    cfg,
    key: getLlmKey(),
    model: cfg.models.decision,
    repo,
    stateText
  });
}

export async function secondaryDecisionFitScore(
  cfg: AuditConfig,
  repo: string,
  stateText: string
): Promise<number | null> {
  const model = (cfg.models.decision_secondary || '').trim();
  if (!model) return null;
  const orKey = (process.env.OPENROUTER_API_KEY || '').trim();
  const base = orKey ? 'https://openrouter.ai/api/v1' : getLlmBase();
  const key = orKey || getLlmKey();
  return queryDecisionModel({
    base,
    cfg,
    key,
    model,
    repo,
    stateText,
    zdr: base.includes('openrouter.ai')
  });
}
