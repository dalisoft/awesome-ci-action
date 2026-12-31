import { afterEach, describe, expect, test } from 'bun:test';
import { postPrReview, upsertPrComment } from '../src/github/comments.ts';

const realFetch = globalThis.fetch;

afterEach(() => {
  globalThis.fetch = realFetch;
});

describe('PR comment & review posting chronology', () => {
  test('upsertPrComment posts a new comment when newer replies exist after the bot comment', async () => {
    const calls: Array<{ method: string; url: string }> = [];
    globalThis.fetch = (async (
      input: string | URL | Request,
      init?: RequestInit
    ) => {
      const url = typeof input === 'string' ? input : input.toString();
      const method = init?.method || 'GET';
      calls.push({ method, url });
      if (method === 'GET') {
        return Response.json([
          { body: '<!-- m --> old audit', id: 10 },
          { body: 'Author reply', id: 11 }
        ]);
      }
      return Response.json({ id: 12 }, { status: 201 });
    }) as unknown as typeof fetch;

    await upsertPrComment('o/r', 415, '<!-- m -->', '<!-- m --> new', 'tok');
    expect(calls[1]).toEqual({
      method: 'POST',
      url: 'https://api.github.com/repos/o/r/issues/415/comments'
    });
  });

  test('upsertPrComment edits in place only when the bot comment is the latest comment', async () => {
    const calls: Array<{ method: string; url: string }> = [];
    globalThis.fetch = (async (
      input: string | URL | Request,
      init?: RequestInit
    ) => {
      const url = typeof input === 'string' ? input : input.toString();
      const method = init?.method || 'GET';
      calls.push({ method, url });
      if (method === 'GET') {
        return Response.json([
          { body: 'Author comment', id: 10 },
          { body: '<!-- m --> old audit', id: 11 }
        ]);
      }
      return Response.json({ id: 11 }, { status: 200 });
    }) as unknown as typeof fetch;

    await upsertPrComment('o/r', 415, '<!-- m -->', '<!-- m --> new', 'tok');
    expect(calls[1]).toEqual({
      method: 'PATCH',
      url: 'https://api.github.com/repos/o/r/issues/comments/11'
    });
  });

  test('postPrReview creates a new review when comments arrived after the previous review', async () => {
    const calls: Array<{ method: string; url: string }> = [];
    globalThis.fetch = (async (
      input: string | URL | Request,
      init?: RequestInit
    ) => {
      const url = typeof input === 'string' ? input : input.toString();
      const method = init?.method || 'GET';
      calls.push({ method, url });
      if (method === 'GET' && url.includes('/reviews')) {
        return Response.json([
          {
            body: '<!-- m --> old',
            commit_id: 'sha1',
            id: 1,
            state: 'CHANGES_REQUESTED',
            submitted_at: '2026-12-31T05:00:00Z'
          }
        ]);
      }
      if (method === 'GET' && url.includes('/comments')) {
        return Response.json([{ created_at: '2026-12-31T05:10:00Z' }]);
      }
      return Response.json({ id: 2 }, { status: 200 });
    }) as unknown as typeof fetch;

    const ok = await postPrReview(
      'o/r',
      415,
      'sha1',
      'REQUEST_CHANGES',
      '<!-- m -->',
      '<!-- m --> new',
      'tok'
    );
    expect(ok).toBe(true);
    expect(calls.find((c) => c.method === 'POST')?.url).toBe(
      'https://api.github.com/repos/o/r/pulls/415/reviews'
    );
    expect(calls.some((c) => c.method === 'PUT')).toBe(false);
  });

  test('postPrReview deletes an empty PENDING draft review on 422 and retries', async () => {
    const calls: Array<{ method: string; url: string }> = [];
    let postCount = 0;
    globalThis.fetch = (async (
      input: string | URL | Request,
      init?: RequestInit
    ) => {
      const url = typeof input === 'string' ? input : input.toString();
      const method = init?.method || 'GET';
      calls.push({ method, url });
      if (method === 'GET' && url.endsWith('/reviews?per_page=100')) {
        return Response.json([{ body: '', id: 99, state: 'PENDING' }]);
      }
      if (method === 'GET' && url.endsWith('/reviews/99/comments')) {
        return Response.json([]);
      }
      if (method === 'GET' && url.includes('/issues/415/comments')) {
        return Response.json([]);
      }
      if (method === 'DELETE' && url.endsWith('/reviews/99')) {
        return Response.json({}, { status: 200 });
      }
      if (method === 'POST' && url.endsWith('/reviews')) {
        postCount += 1;
        return postCount === 1
          ? Response.json({ message: 'pending review' }, { status: 422 })
          : Response.json({ id: 100 }, { status: 200 });
      }
      return Response.json({}, { status: 200 });
    }) as unknown as typeof fetch;

    const ok = await postPrReview(
      'o/r',
      415,
      'sha2',
      'REQUEST_CHANGES',
      '<!-- m -->',
      '<!-- m --> body',
      'tok'
    );
    expect(ok).toBe(true);
    expect(calls.some((c) => c.method === 'DELETE')).toBe(true);
    expect(postCount).toBe(2);
  });

  test('postPrReview submits a non-empty PENDING review as COMMENT on 422 and retries', async () => {
    const calls: Array<{ method: string; url: string }> = [];
    let postCount = 0;
    globalThis.fetch = (async (
      input: string | URL | Request,
      init?: RequestInit
    ) => {
      const url = typeof input === 'string' ? input : input.toString();
      const method = init?.method || 'GET';
      calls.push({ method, url });
      if (method === 'GET' && url.endsWith('/reviews?per_page=100')) {
        return Response.json([{ body: '', id: 77, state: 'PENDING' }]);
      }
      if (method === 'GET' && url.endsWith('/reviews/77/comments')) {
        return Response.json([{ id: 501 }]);
      }
      if (method === 'GET' && url.includes('/issues/415/comments')) {
        return Response.json([]);
      }
      if (method === 'POST' && url.endsWith('/reviews/77/events')) {
        return Response.json({ state: 'COMMENTED' }, { status: 200 });
      }
      if (method === 'POST' && url.endsWith('/reviews')) {
        postCount += 1;
        return postCount === 1
          ? Response.json({ message: 'pending review' }, { status: 422 })
          : Response.json({ id: 78 }, { status: 200 });
      }
      return Response.json({}, { status: 200 });
    }) as unknown as typeof fetch;

    const ok = await postPrReview(
      'o/r',
      415,
      'sha2',
      'REQUEST_CHANGES',
      '<!-- m -->',
      '<!-- m --> body',
      'tok'
    );
    expect(ok).toBe(true);
    expect(
      calls.some(
        (c) => c.method === 'POST' && c.url.endsWith('/reviews/77/events')
      )
    ).toBe(true);
    expect(calls.some((c) => c.method === 'DELETE')).toBe(false);
    expect(postCount).toBe(2);
  });
});
