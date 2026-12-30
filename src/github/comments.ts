import { ghApi, ghWrite } from './api.ts';

export type ReviewEvent = 'APPROVE' | 'COMMENT' | 'REQUEST_CHANGES';

export interface PreviousAuditState {
  prevFailedChecks: string[];
  prevReasons: string[];
  prevVerdict?: string;
}

export async function getPreviousAuditState(
  repo: string,
  prNumber: number,
  token: string
): Promise<PreviousAuditState> {
  const [reviews, comments] = await Promise.all([
    ghApi<Array<{ body?: string }>>(
      `repos/${repo}/pulls/${prNumber}/reviews?per_page=100`,
      token
    ).catch(() => []),
    ghApi<Array<{ body?: string }>>(
      `repos/${repo}/issues/${prNumber}/comments?per_page=100`,
      token
    ).catch(() => [])
  ]);

  const allBodies = [...reviews, ...comments]
    .map((x) => x.body || '')
    .filter(Boolean);

  let prevFailedChecks: string[] = [];
  let prevReasons: string[] = [];
  let prevVerdict: string | undefined;

  for (const body of allBodies) {
    const pf = body.match(/<!-- awesome-preflight:(\{[\s\S]*?\}) -->/);
    if (pf) {
      try {
        const parsed = JSON.parse(pf[1]) as { failed?: string[] };
        if (Array.isArray(parsed.failed)) prevFailedChecks = parsed.failed;
      } catch {}
    }
    const au = body.match(/<!-- awesome-audit:(\{[\s\S]*?\}) -->/);
    if (au) {
      try {
        const parsed = JSON.parse(au[1]) as {
          reasons?: string[];
          verdict?: string;
        };
        if (Array.isArray(parsed.reasons)) prevReasons = parsed.reasons;
        if (parsed.verdict) prevVerdict = parsed.verdict;
      } catch {}
    }
  }

  return { prevFailedChecks, prevReasons, prevVerdict };
}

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

/** Resolves to false when no formal review was posted (comment fallback). */
export async function postPrReview(
  repo: string,
  prNumber: number,
  commitSha: string,
  event: ReviewEvent,
  marker: string,
  body: string,
  token: string
): Promise<boolean> {
  const reviews = await ghApi<
    Array<{ body?: string; commit_id?: string; id: number; state?: string }>
  >(`repos/${repo}/pulls/${prNumber}/reviews?per_page=100`, token).catch(
    () => []
  );
  const expectedState =
    event === 'APPROVE'
      ? 'APPROVED'
      : event === 'REQUEST_CHANGES'
        ? 'CHANGES_REQUESTED'
        : 'COMMENTED';
  const dup = [...reviews]
    .reverse()
    .find(
      (r) =>
        r.state === expectedState &&
        r.commit_id === commitSha &&
        r.body?.includes(marker)
    );
  if (dup) {
    if (dup.body === body) return true;
    const upd = await ghWrite(
      'PUT',
      `repos/${repo}/pulls/${prNumber}/reviews/${dup.id}`,
      { body },
      token
    );
    if (upd.ok) return true;
    await ghWrite(
      'PUT',
      `repos/${repo}/pulls/${prNumber}/reviews/${dup.id}/dismissals`,
      { message: 'Superseded by updated review.' },
      token
    ).catch(() => undefined);
  }

  const res = await ghWrite(
    'POST',
    `repos/${repo}/pulls/${prNumber}/reviews`,
    { body, commit_id: commitSha || undefined, event },
    token
  );
  if (!res.ok) {
    await upsertPrComment(repo, prNumber, marker, body, token);
  }
  return res.ok;
}

export async function postRequestChanges(
  repo: string,
  prNumber: number,
  commitSha: string,
  marker: string,
  body: string,
  token: string
): Promise<boolean> {
  return postPrReview(
    repo,
    prNumber,
    commitSha,
    'REQUEST_CHANGES',
    marker,
    body,
    token
  );
}

export async function closePr(
  repo: string,
  prNumber: number,
  token: string
): Promise<void> {
  const res = await ghWrite(
    'PATCH',
    `repos/${repo}/pulls/${prNumber}`,
    { state: 'closed' },
    token
  );
  if (!res.ok) console.warn(`[warn] Close PR HTTP ${res.status}`);
}
