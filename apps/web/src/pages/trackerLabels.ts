import type { ApplicationSource, Arrangement, EmploymentType, ExperienceLevel, Stage } from '@ffr/contract';

export const STAGE_LABELS: Record<Stage, string> = {
  applied: 'Applied',
  assessment: 'Assessment',
  interview: 'Interview',
  follow_up: 'Followed up',
  offer: 'Offer',
  rejected: 'Rejected',
  ghosted: 'Ghosted',
  withdrawn: 'Withdrawn',
};

/** Stages that can be added after an application is logged, in the order they usually happen. */
export const LATER_STAGES: Exclude<Stage, 'applied'>[] = [
  'assessment',
  'interview',
  'follow_up',
  'offer',
  'rejected',
  'ghosted',
  'withdrawn',
];

export const SOURCE_LABELS: Record<ApplicationSource, string> = {
  company_site: 'Company website',
  linkedin: 'LinkedIn',
  indeed: 'Indeed',
  handshake: 'Handshake',
  job_board: 'Other job board',
  referral: 'Referral',
  recruiter: 'Recruiter',
  career_fair: 'Career fair',
  other: 'Other',
};

export const LEVEL_LABELS: Record<ExperienceLevel, string> = { entry: 'Entry level', junior: 'Junior', mid: 'Mid level', senior: 'Senior' };
export const TYPE_LABELS: Record<EmploymentType, string> = { full_time: 'Full-time', part_time: 'Part-time', internship: 'Internship' };
export const ARRANGEMENT_LABELS: Record<Arrangement, string> = { remote: 'Remote', hybrid: 'Hybrid', on_site: 'On-site' };

export const entries = <K extends string>(labels: Record<K, string>) => Object.entries(labels) as [K, string][];

import type { FurthestStage, OutcomeKind } from '@ffr/contract';

export const OUTCOME_LABELS: Record<OutcomeKind, string> = {
  applications: 'Applications',
  assessment: 'Assessment',
  interview: 'Interviews',
  offer: 'Offers',
  in_progress: 'In progress',
  withdrawn: 'Withdrawn',
  rejected: 'Rejected',
  ghosted: 'Ghosted',
};

export const FURTHEST_LABELS: Record<FurthestStage, string> = {
  applied: 'No response yet',
  assessment: 'Assessment',
  interview: 'Interview',
  offer: 'Offer',
};
