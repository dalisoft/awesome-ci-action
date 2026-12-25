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

export async function decisionFitScore(
  cfg: AuditConfig,
  repo: string,
  stateText: string
): Promise<number | null> {
  const base = getLlmBase();
  const neon = isNeonGateway(base);
  const root = base.replace(/\/v1$/, '');
  const endpoint = neon
    ? `${root}/typesafe/v1/systemone`
    : `${root}/v1/decisions`;

  const useNoul =
    neon ||
    cfg.models.decision.includes('jev') ||
    cfg.models.decision.includes('gemini-decision') ||
    cfg.models.decision.includes('d1.3');

  const question = useNoul
    ? {
        criteria: { false: cfg.criteria.exclude, true: cfg.criteria.include },
        instructions: `Does this project belong in ${repo}?`,
        type: 'noul'
      }
    : {
        criteria: { NO: cfg.criteria.exclude, YES: cfg.criteria.include },
        description: `Does this project belong in ${repo}?`,
        type: 'choice'
      };

  const res = await fetch(endpoint, {
    body: JSON.stringify({
      model: cfg.models.decision,
      questions: { fit: question },
      state: sanitizeText(stateText, 1200)
    }),
    headers: {
      Authorization: `Bearer ${getLlmKey()}`,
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
