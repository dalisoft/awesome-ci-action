import { appendFileSync } from 'node:fs';

export function arg(name: string): string | undefined {
  return process.argv
    .find((a) => a.startsWith(`--${name}=`))
    ?.slice(name.length + 3);
}

export function setOutput(name: string, value: string): void {
  const out = process.env.GITHUB_OUTPUT;
  if (out) appendFileSync(out, `${name}=${value}\n`);
}

export function isSkippedAuthor(author: string): boolean {
  const maintainer = (process.env.MAINTAINER_LOGIN || 'dalisoft').toLowerCase();
  const login = author.toLowerCase();
  return login === maintainer || login === 'dependabot[bot]';
}

export function getGhToken(): string {
  return (
    process.env.REVIEWER_TOKEN ||
    process.env.GITHUB_TOKEN ||
    process.env.GH_TOKEN ||
    ''
  );
}
