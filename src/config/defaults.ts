export type CheckMode = 'check' | 'skip';
export type GateMode = 'fail' | 'off' | 'warn';
export type BranchUpToDateMode = GateMode;

export interface AuditChecksConfig {
  require_english: boolean;
  require_public_pricing: boolean;
  require_self_serve: boolean;
  verify_pricing_table: boolean;
}

export interface PrValidationConfig {
  branch: CheckMode;
  commits: CheckMode;
  presets: string;
  title: CheckMode;
}

export interface ReviewerConfig {
  email: string;
  name: string;
  on_behalf_of?: string;
  style?: string;
  url?: string;
}

export interface AuditConfig {
  allowed_files: string[];
  authorized_access: string[];
  auto_close_project_age: number;
  auto_merge: boolean;
  auto_merge_min_score: number;
  blocked_hosts: string[];
  checks: AuditChecksConfig;
  criteria: {
    exclude: string;
    extra_rules?: string[];
    include: string;
  };
  ignored_sections: string[];
  max_added_entries_for_automerge: number;
  minimum_account_age: number;
  minimum_github_stars: number;
  minimum_project_age: number;
  models: {
    vision: string;
    vision_reasoning_effort?: 'high' | 'low' | 'medium';
  };
  pr: PrValidationConfig;
  reject_max_score: number;
  require_branch_up_to_date: BranchUpToDateMode;
  require_starred: boolean;
  reviewer: ReviewerConfig;
  signed_commits: GateMode;
}

export const DEFAULT_CONFIG: AuditConfig = {
  allowed_files: ['README.md'],
  authorized_access: ['dalisoft', 'dependabot[bot]'],
  auto_close_project_age: 15,
  auto_merge: false,
  auto_merge_min_score: 0.84,
  blocked_hosts: [
    'x.com',
    'twitter.com',
    't.co',
    'youtube.com',
    'youtu.be',
    'medium.com',
    'reddit.com'
  ],
  checks: {
    require_english: true,
    require_public_pricing: false,
    require_self_serve: false,
    verify_pricing_table: false
  },
  criteria: {
    exclude: 'Dead site, parked domain, wrapper, spam, duplicate, or off-topic',
    extra_rules: [],
    include: 'Active, legitimate, well-documented product or OSS project'
  },
  ignored_sections: [
    'contents',
    'table of contents',
    'contributing',
    'license',
    'legend',
    'about'
  ],
  max_added_entries_for_automerge: 1,
  minimum_account_age: 60,
  minimum_github_stars: 10,
  minimum_project_age: 45,
  models: {
    vision: 'gpt-6-luna',
    vision_reasoning_effort: 'high'
  },
  pr: {
    branch: 'skip',
    commits: 'skip',
    presets: 'conventional-commits',
    title: 'skip'
  },
  reject_max_score: 0.36,
  require_branch_up_to_date: 'warn',
  require_starred: true,
  reviewer: {
    email: 'opensource@dalisoft.uz',
    name: 'Davlatjon Shavkatov',
    on_behalf_of: 'Dav',
    style:
      'Write like a friendly, direct open-source maintainer: start with "Hey @<author>, thank you for your contribution!". If changes are needed, list 1-4 short concrete bullets (flat monthly $/m price, English page, correct category, direct link, self-serve) and end with "Once updated, ping me and I will be happy to review and merge!". If rejecting, briefly state why it does not fit and invite them to re-open if fixed. If everything looks good, write 1-2 warm sentences. Never ask for a star (it is checked separately before this review). No corporate fluff.',
    url: 'https://github.com/dalisoft'
  },
  signed_commits: 'warn'
};
