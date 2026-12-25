import { ghApi, ghWrite } from './api.ts';

export async function upsertPrComment(
  repo: string,
  prNumber: number,
  marker: string,
  body: string,
  token: string
): Promise<void> {
  const comments = await ghApi<Array<{ body: string; id: number }>>(
    `repos/${repo}/issues/${prNumber}/comments?per_page=100`,
    token
  );
  const existing = comments.find((c) => c.body?.includes(marker));
  const path = existing
    ? `repos/${repo}/issues/comments/${existing.id}`
    : `repos/${repo}/issues/${prNumber}/comments`;
  const res = await ghWrite(existing ? 'PATCH' : 'POST', path, { body }, token);
  if (!res.ok) console.warn(`[warn] PR comment HTTP ${res.status}`);
}

export async function postRequestChanges(
  repo: string,
  prNumber: number,
  commitSha: string,
  marker: string,
  body: string,
  token: string
): Promise<void> {
  const reviews = await ghApi<
    Array<{ body?: string; commit_id?: string; state?: string }>
  >(`repos/${repo}/pulls/${prNumber}/reviews?per_page=100`, token).catch(
    () => []
  );
  const dup = reviews.find(
    (r) =>
      r.state === 'CHANGES_REQUESTED' &&
      r.commit_id === commitSha &&
      r.body?.includes(marker)
  );
  if (dup) return;

  const res = await ghWrite(
    'POST',
    `repos/${repo}/pulls/${prNumber}/reviews`,
    { body, commit_id: commitSha || undefined, event: 'REQUEST_CHANGES' },
    token
  );
  if (!res.ok) {
    await ghWrite(
      'POST',
      `repos/${repo}/issues/${prNumber}/comments`,
      { body },
      token
    );
  }
}
