import { type DbClient, withRepoContext } from './client.ts';

export interface DedupMatch {
  matchType: 'exact' | 'fuzzy_title';
  section: string;
  similarity: number;
  sourceRef: string;
  status: string;
  title: string;
  urlKey: string;
}

export async function checkDedup(
  sql: DbClient,
  repo: string,
  urlKey: string,
  title: string
): Promise<DedupMatch | null> {
  return withRepoContext(sql, repo, async (tx) => {
    const exact = await tx`
      SELECT url_key, title, section, status, source_ref
      FROM awesome_items
      WHERE repo = ${repo} AND url_key = ${urlKey}
      LIMIT 1
    `;
    if (exact.length > 0) {
      const r = exact[0];
      return {
        matchType: 'exact',
        section: String(r.section),
        similarity: 1,
        sourceRef: String(r.source_ref),
        status: String(r.status),
        title: String(r.title),
        urlKey: String(r.url_key)
      };
    }

    const fuzzy = await tx`
      SELECT url_key, title, section, status, source_ref,
             GREATEST(similarity(url_key, ${urlKey}), similarity(lower(title), lower(${title}))) AS sim
      FROM awesome_items
      WHERE repo = ${repo}
        AND (similarity(url_key, ${urlKey}) > 0.78 OR similarity(lower(title), lower(${title})) > 0.85)
      ORDER BY sim DESC
      LIMIT 1
    `;
    if (fuzzy.length === 0) return null;
    const r = fuzzy[0];
    return {
      matchType: 'fuzzy_title',
      section: String(r.section),
      similarity: Number(r.sim),
      sourceRef: String(r.source_ref),
      status: String(r.status),
      title: String(r.title),
      urlKey: String(r.url_key)
    };
  });
}
