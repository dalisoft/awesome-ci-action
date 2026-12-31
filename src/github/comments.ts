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
  const last = comments[comments.length - 1];
  const canEditLast = Boolean(last?.body?.includes(marker));
  const path = canEditLast
    ? `repos/${repo}/issues/comments/${last.id}`
    : `repos/${repo}/issues/${prNumber}/comments`;
  const res = await ghWrite(
    canEditLast ? 'PATCH' : 'POST',
    path,
    { body },
    token
  );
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
  const [reviews, comments] = await Promise.all([
    ghApi<
      Array<{
        body?: string;
        commit_id?: string;
        id: number;
        state?: string;
        submitted_at?: string;
      }>
    >(`repos/${repo}/pulls/${prNumber}/reviews?per_page=100`, token).catch(
      () => []
    ),
    ghApi<Array<{ created_at?: string }>>(
      `repos/${repo}/issues/${prNumber}/comments?per_page=100`,
      token
    ).catch(() => [])
  ]);
  const expectedState =
    event === 'APPROVE'
      ? 'APPROVED'
      : event === 'REQUEST_CHANGES'
        ? 'CHANGES_REQUESTED'
        : 'COMMENTED';
  const lastReview = [...reviews]
    .reverse()
    .find((r) => r.state && r.state !== 'PENDING');
  const dup =
    lastReview &&
    lastReview.state === expectedState &&
    lastReview.commit_id === commitSha &&
    lastReview.body?.includes(marker)
      ? lastReview
      : undefined;
  const dupTime = dup?.submitted_at ? Date.parse(dup.submitted_at) : 0;
  const hasNewerComment =
    dupTime > 0 &&
    comments.some((c) => c.created_at && Date.parse(c.created_at) > dupTime);

  if (dup && !hasNewerComment) {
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

  const payload = { body, commit_id: commitSha || undefined, event };
  let res = await ghWrite(
    'POST',
    `repos/${repo}/pulls/${prNumber}/reviews`,
    payload,
    token
  );
  if (!res.ok && res.status === 422) {
    const pending = reviews.find((r) => r.state === 'PENDING');
    if (pending) {
      const pendingComments = await ghApi<unknown[]>(
        `repos/${repo}/pulls/${prNumber}/reviews/${pending.id}/comments`,
        token
      ).catch(() => null);
      const isEmpty =
        !pending.body?.trim() &&
        pendingComments !== null &&
        pendingComments.length === 0;
      const cleared = isEmpty
        ? await ghWrite(
            'DELETE',
            `repos/${repo}/pulls/${prNumber}/reviews/${pending.id}`,
            {},
            token
          )
        : await ghWrite(
            'POST',
            `repos/${repo}/pulls/${prNumber}/reviews/${pending.id}/events`,
            { event: 'COMMENT' },
            token
          );
      if (cleared.ok) {
        res = await ghWrite(
          'POST',
          `repos/${repo}/pulls/${prNumber}/reviews`,
          payload,
          token
        );
      }
    }
  }
  if (!res.ok) {
    console.warn(`[warn] PR review POST HTTP ${res.status}`);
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
