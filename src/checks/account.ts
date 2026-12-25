import { ghApi } from '../github/api.ts';

export async function checkAccountAge(
  author: string,
  token: string
): Promise<{ accountAgeDays: number; followers: number; publicRepos: number }> {
  const user = await ghApi<{
    created_at: string;
    followers: number;
    public_repos: number;
  }>(`users/${encodeURIComponent(author)}`, token);
  const ms = Date.now() - new Date(user.created_at).getTime();
  return {
    accountAgeDays: Math.floor(ms / 86400000),
    followers: user.followers || 0,
    publicRepos: user.public_repos || 0
  };
}

export async function checkAuthorStarredRepo(
  author: string,
  repoFullName: string,
  token: string
): Promise<boolean> {
  const target = repoFullName.toLowerCase();
  for (let page = 1; page <= 3; page++) {
    try {
      const starred = await ghApi<Array<{ full_name: string }>>(
        `users/${encodeURIComponent(author)}/starred?per_page=100&page=${page}`,
        token
      );
      if (starred.some((r) => r.full_name.toLowerCase() === target))
        return true;
      if (starred.length < 100) return false;
    } catch {
      return false;
    }
  }
  return false;
}
