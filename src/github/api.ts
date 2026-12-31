const GH_HEADERS = (token: string) => ({
  Accept: 'application/vnd.github+json',
  Authorization: `Bearer ${token}`,
  'User-Agent': 'dalisoft-awesome-ci-action',
  'X-GitHub-Api-Version': '2022-11-28'
});

export async function ghApi<T>(path: string, token: string): Promise<T> {
  const res = await fetch(
    `https://api.github.com/${path.replace(/^\/+/, '')}`,
    {
      headers: GH_HEADERS(token),
      signal: AbortSignal.timeout(15000)
    }
  );
  if (!res.ok) throw new Error(`GitHub API ${path} -> HTTP ${res.status}`);
  return (await res.json()) as T;
}

export async function ghWrite(
  method: 'DELETE' | 'PATCH' | 'POST' | 'PUT',
  path: string,
  body: Record<string, unknown>,
  token: string
): Promise<Response> {
  return fetch(`https://api.github.com/${path.replace(/^\/+/, '')}`, {
    body: method === 'DELETE' ? undefined : JSON.stringify(body),
    headers: { ...GH_HEADERS(token), 'Content-Type': 'application/json' },
    method,
    signal: AbortSignal.timeout(15000)
  });
}
