import { type DbClient, withRepoContext } from './client.ts';

export interface PrAuditRow {
  accountAgeDays: number | null;
  author: string;
  authorStarred: boolean | null;
  autoMerged: boolean;
  commitSha: string;
  decisionScore: number | null;
  embedScore: number | null;
  fitScore: number | null;
  predictedSection: string;
  prNumber: number;
  projectAgeDays: number | null;
  reasons: string[];
  repo: string;
  shadowMode: boolean;
  targetSection: string;
  url: string;
  urlKey: string;
  verdict: string;
  vlmJson: Record<string, unknown> | null;
}

export async function recordPrAudit(
  sql: DbClient,
  row: PrAuditRow
): Promise<void> {
  const reasons = JSON.stringify(row.reasons);
  const vlm = row.vlmJson ? JSON.stringify(row.vlmJson) : null;
  await withRepoContext(sql, row.repo, async (tx) => {
    await tx`
      INSERT INTO pr_audits (
        repo, pr_number, commit_sha, author, url_key, url,
        target_section, predicted_section, account_age_days, project_age_days,
        author_starred, embed_score, decision_score, fit_score,
        verdict, shadow_mode, auto_merged, reasons, vlm_json
      ) VALUES (
        ${row.repo}, ${row.prNumber}, ${row.commitSha}, ${row.author}, ${row.urlKey}, ${row.url},
        ${row.targetSection}, ${row.predictedSection}, ${row.accountAgeDays}, ${row.projectAgeDays},
        ${row.authorStarred}, ${row.embedScore}, ${row.decisionScore}, ${row.fitScore},
        ${row.verdict}, ${row.shadowMode}, ${row.autoMerged}, ${reasons}::jsonb, ${vlm}::jsonb
      )
      ON CONFLICT (repo, pr_number, commit_sha) DO UPDATE SET
        verdict = EXCLUDED.verdict,
        fit_score = EXCLUDED.fit_score,
        embed_score = EXCLUDED.embed_score,
        decision_score = EXCLUDED.decision_score,
        reasons = EXCLUDED.reasons,
        vlm_json = EXCLUDED.vlm_json,
        auto_merged = EXCLUDED.auto_merged
    `;
  });
}
