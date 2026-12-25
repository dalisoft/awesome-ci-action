import { type DbClient, toVectorLiteral, withRepoContext } from './client.ts';

export interface SectionMatch {
  embedFitScore: number;
  predictedSection: string;
  predictedSim: number;
  targetSim: number | null;
}

export async function matchSectionAndFit(
  sql: DbClient,
  repo: string,
  targetSection: string,
  embedding: number[]
): Promise<SectionMatch | null> {
  const vecLit = toVectorLiteral(embedding);

  return withRepoContext(sql, repo, async (tx) => {
    await tx`SET LOCAL hnsw.ef_search = 64`;

    const sections = (await tx`
      SELECT section, 1 - (centroid <=> ${vecLit}::halfvec) AS sim
      FROM section_centroids
      WHERE repo = ${repo}
      ORDER BY centroid <=> ${vecLit}::halfvec
      LIMIT 5
    `) as Array<{ section: string; sim: number }>;
    if (sections.length === 0) return null;

    const neighbors = (await tx`
      SELECT 1 - (embedding <=> ${vecLit}::halfvec) AS sim
      FROM awesome_items
      WHERE repo = ${repo} AND status = 'active' AND embedding IS NOT NULL
      ORDER BY embedding <=> ${vecLit}::halfvec
      LIMIT 5
    `) as Array<{ sim: number }>;

    const targetRow = (await tx`
      SELECT 1 - (centroid <=> ${vecLit}::halfvec) AS sim
      FROM section_centroids
      WHERE repo = ${repo} AND lower(section) = lower(${targetSection})
      LIMIT 1
    `) as Array<{ sim: number }>;

    const topKnn =
      neighbors.length > 0
        ? neighbors.reduce((s, r) => s + Number(r.sim), 0) / neighbors.length
        : Number(sections[0].sim);

    return {
      embedFitScore: Math.max(0, Math.min(1, (topKnn - 0.25) / 0.55)),
      predictedSection: String(sections[0].section),
      predictedSim: Number(sections[0].sim),
      targetSim: targetRow.length > 0 ? Number(targetRow[0].sim) : null
    };
  });
}
