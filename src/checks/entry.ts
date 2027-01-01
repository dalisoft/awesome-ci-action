import type { AuditConfig } from '../config/defaults.ts';
import type { VlmAuditResult } from '../providers/vision.ts';
import { detectCurrencyMismatch } from './currency.ts';
import type { ParsedEntry } from './diff.ts';
import { buildLocalIndex } from './local-index.ts';
import type { CheckItem } from './pr.ts';
import {
  extractGitHubRepo,
  fetchDomainAgeDays,
  fetchGitHubProjectInfo
} from './project.ts';
import { checkUrlHygiene, resolveFinalUrl } from './url.ts';

export async function runEntryChecks(
  entry: ParsedEntry,
  baseEntries: ParsedEntry[],
  cfg: AuditConfig,
  token: string,
  isUpdate = false
): Promise<CheckItem[]> {
  const checks: CheckItem[] = [checkUrlHygiene(entry, cfg.blocked_hosts)];
  const ghRepo = extractGitHubRepo(entry.url);
  const [ghInfo, rdapDays, resolved] = await Promise.all([
    ghRepo ? fetchGitHubProjectInfo(ghRepo, token) : Promise.resolve(null),
    ghRepo ? Promise.resolve(null) : fetchDomainAgeDays(entry.host),
    resolveFinalUrl(entry.url)
  ]);

  if (!isUpdate) {
    const localIndex = buildLocalIndex(baseEntries);
    try {
      const dup =
        localIndex.findNearDuplicate(entry) ||
        (resolved
          ? baseEntries.find((e) => e.urlKey === resolved.urlKey) || null
          : null);
      checks.push({
        detail: dup
          ? `Matches \`${dup.title}\` in \`${dup.section}\``
          : 'Unique (local SQLite FTS5 + TF-IDF)',
        fixHint: 'Project (or its redirected domain) is already in README.md.',
        id: 'readme_dedup',
        label: 'No Duplicate in README',
        ok: !dup
      });
    } finally {
      localIndex.close();
    }
  }

  if (resolved && resolved.host !== entry.host) {
    checks.push({
      detail: `Redirects \`${entry.host}\` → \`${resolved.host}\``,
      fixHint: `Use the canonical final URL (\`${resolved.finalUrl}\`) instead of a redirect.`,
      id: 'domain_redirect',
      label: 'Direct Canonical Domain',
      ok: false
    });
  }

  const dLen = entry.description.length;
  const isBareLink = entry.rawLine.startsWith('- <');
  checks.push({
    detail: !entry.section
      ? 'Missing section heading'
      : `${dLen} chars in \`${entry.section}\``,
    fixHint: 'Place under a valid category heading.',
    id: 'description_section',
    label: 'Section & Format',
    ok: Boolean(entry.section) && (isBareLink || dLen <= 320)
  });

  const age = ghInfo ? ghInfo.ageDays : rdapDays;
  if (!isUpdate && age != null) {
    const autoClose =
      cfg.auto_close_project_age > 0 && age <= cfg.auto_close_project_age;
    checks.push({
      closeReason: autoClose
        ? `Your project does not meet the minimum age requirement (**${age}d** old, minimum is **${cfg.minimum_project_age} days**).\n\nOnce your project reaches at least **${cfg.minimum_project_age} days**, feel free to open a PR again and I'm happy to review and merge!`
        : undefined,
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
    flags.push(...vlm.red_flags.map((f) => `AI-review decision: ${f}`));
  }
  if (cfg.checks.require_english && vlm?.is_english === false) {
    flags.push('Website does not appear to have an English version.');
  }
  const isDirectorySection = /^(aggregators|resources|tools)$/i.test(
    entry.section.split('>').pop()?.trim() || ''
  );
  const isSelfHostedOrFreeOss =
    vlm?.pricing_model === 'free_oss' ||
    /\b(self[- ]?hosted|your\s+infrastructure|your\s+infra)\b/i.test(
      `${entry.section} ${entry.rawLine} ${entry.description}`
    );
  const skipPricing = isDirectorySection || isSelfHostedOrFreeOss;
  if (
    !skipPricing &&
    cfg.checks.require_public_pricing &&
    vlm?.has_public_pricing === false
  ) {
    flags.push('No public pricing page found.');
  }
  if (
    !skipPricing &&
    cfg.checks.require_self_serve &&
    vlm?.is_self_serve === false
  ) {
    flags.push('Product requires sales contact/quota (not self-serve).');
  }
  if (!skipPricing && cfg.checks.verify_pricing_table) {
    if (vlm?.price_matches_table === false) {
      flags.push(
        'Claimed table price/tier does not match the live pricing page.'
      );
    } else {
      const currencyMismatch = detectCurrencyMismatch(entry.rawLine, vlm);
      if (currencyMismatch) flags.push(currencyMismatch);
    }
  }
  if (entry.pricingUrl && /(\/api\/|\.json($|\?))/i.test(entry.pricingUrl)) {
    flags.push('Pricing link must be a web page, not an API endpoint.');
  }
  return flags;
}
