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

export function isSkippedAuthor(
  author: string,
  authorized?: string[]
): boolean {
  const login = author.toLowerCase();
  const base = login.replace(/\[bot\]$/, '');
  const list = (
    authorized ??
    (
      process.env.INPUT_AUTHORIZED_ACCESS ||
      `${process.env.MAINTAINER_LOGIN || 'dalisoft'},dependabot[bot]`
    )
      .split(',')
      .map((s) => s.trim())
      .filter(Boolean)
  ).map((s) => s.toLowerCase());
  return list.some((a) => {
    const aBase = a.replace(/\[bot\]$/, '');
    return a === login || aBase === base;
  });
}

export function getGhToken(): string {
  return (
    process.env.REVIEWER_TOKEN ||
    process.env.GITHUB_TOKEN ||
    process.env.GH_TOKEN ||
    ''
  );
}
