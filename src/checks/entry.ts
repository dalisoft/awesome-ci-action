import type { AuditConfig } from '../config/defaults.ts';
import type { VlmAuditResult } from '../providers/vision.ts';
import type { ParsedEntry } from './diff.ts';
import type { CheckItem } from './pr.ts';
import {
  extractGitHubRepo,
  fetchDomainAgeDays,
  fetchGitHubProjectInfo
} from './project.ts';
import { checkUrlHygiene } from './url.ts';

export async function runEntryChecks(
  entry: ParsedEntry,
  baseEntries: ParsedEntry[],
  cfg: AuditConfig,
  token: string
): Promise<CheckItem[]> {
  const checks: CheckItem[] = [checkUrlHygiene(entry, cfg.blocked_hosts)];

  const dupUrl = baseEntries.find((e) => e.urlKey === entry.urlKey);
  const dupTitle = baseEntries.find(
    (e) => e.title.toLowerCase() === entry.title.toLowerCase()
  );
  checks.push({
    detail: dupUrl
      ? `URL already in \`${dupUrl.section}\``
      : dupTitle
        ? `Title exists in \`${dupTitle.section}\``
        : 'Unique',
    fixHint: 'Project is already listed in README.md.',
    id: 'readme_dedup',
    label: 'No Duplicate in README',
    ok: !dupUrl && !dupTitle
  });

  const dLen = entry.description.length;
  checks.push({
    detail: !entry.section
      ? 'Missing section heading'
      : `${dLen} chars in \`${entry.section}\``,
    fixHint: 'Place under a category heading with a 12–280 char description.',
    id: 'description_section',
    label: 'Section & Description',
    ok: Boolean(entry.section) && dLen >= 12 && dLen <= 280
  });

  const ghRepo = extractGitHubRepo(entry.url);
  const [ghInfo, rdapDays] = await Promise.all([
    ghRepo ? fetchGitHubProjectInfo(ghRepo, token) : Promise.resolve(null),
    ghRepo ? Promise.resolve(null) : fetchDomainAgeDays(entry.host)
  ]);

  const age = ghInfo ? ghInfo.ageDays : rdapDays;
  if (age != null) {
    checks.push({
      detail: `**${age}d** old`,
      fixHint: `Project must be ≥ ${cfg.minimum_project_age} days old.`,
      id: 'project_age',
      label: `Project / Domain Age (≥ ${cfg.minimum_project_age}d)`,
      ok: age >= cfg.minimum_project_age
    });
  }

  if (ghInfo) {
    checks.push({
      detail: ghInfo.archived
        ? 'Archived'
        : `⭐ ${ghInfo.stars} (min ${cfg.minimum_github_stars})`,
      fixHint: ghInfo.archived
        ? 'Archived repos cannot be added.'
        : `Needs ≥ ${cfg.minimum_github_stars} GitHub stars.`,
      id: 'github_health',
      label: 'GitHub Health',
      ok: !ghInfo.archived && ghInfo.stars >= cfg.minimum_github_stars
    });
  }

  return checks;
}

export function evaluateVlmChecks(
  cfg: AuditConfig,
  entry: ParsedEntry,
  vlm: VlmAuditResult | null
): string[] {
  const flags: string[] = [];
  if (vlm?.red_flags?.length) {
    flags.push(`VLM flags: ${vlm.red_flags.join('; ')}`);
  }
  if (cfg.checks.require_english && vlm?.is_english === false) {
    flags.push('Website does not appear to have an English version.');
  }
  if (cfg.checks.require_public_pricing && vlm?.has_public_pricing === false) {
    flags.push('No public pricing page found.');
  }
  if (cfg.checks.require_self_serve && vlm?.is_self_serve === false) {
    flags.push('Product requires sales contact/quota (not self-serve).');
  }
  if (cfg.checks.verify_pricing_table && vlm?.price_matches_table === false) {
    flags.push(
      'Claimed table price/tier does not match the live pricing page.'
    );
  }
  if (entry.pricingUrl && /(\/api\/|\.json($|\?))/i.test(entry.pricingUrl)) {
    flags.push('Pricing link must be a web page, not an API endpoint.');
  }
  return flags;
}
