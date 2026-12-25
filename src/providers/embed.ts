import { getLlmBase, getLlmKey, sanitizeText } from './llm.ts';

export async function embedTexts(
  texts: string[],
  model: string,
  inputType: 'document' | 'query' = 'document'
): Promise<number[][]> {
  const base = getLlmBase();
  const endpoint = base.endsWith('/v1')
    ? `${base}/embeddings`
    : `${base}/v1/embeddings`;
  const body: Record<string, unknown> = {
    input: texts.map((t) => sanitizeText(t, 1200)),
    model
  };
  if (model.includes('pplx-embed')) body.input_type = inputType;

  const res = await fetch(endpoint, {
    body: JSON.stringify(body),
    headers: {
      Authorization: `Bearer ${getLlmKey()}`,
      'Content-Type': 'application/json'
    },
    method: 'POST',
    signal: AbortSignal.timeout(30000)
  });
  if (!res.ok) {
    throw new Error(
      `Embeddings HTTP ${res.status}: ${(await res.text()).slice(0, 160)}`
    );
  }
  const data = (await res.json()) as {
    data: Array<{ embedding: number[]; index: number }>;
  };
  return data.data.sort((a, b) => a.index - b.index).map((d) => d.embedding);
}
