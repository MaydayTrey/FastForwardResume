import { z } from 'zod';
import {
  EmploymentTypeSchema,
  ExperienceLevelSchema,
  MAX_TITLE_SUGGESTIONS,
  TitleSuggestionSchema,
} from '@ffr/records';
import type { EmploymentType, ExperienceLevel, TitleSuggestion } from '@ffr/records';
import type { ModelTask } from '../model/runModelTask.ts';

const LEVELS: Record<ExperienceLevel, string> = {
  entry: 'entry level, no prior professional experience',
  junior: 'junior, about one to two years of experience',
  mid: 'mid level',
  senior: 'senior',
};
const TYPES: Record<EmploymentType, string> = {
  full_time: 'full-time',
  part_time: 'part-time',
  internship: 'internship',
};

export interface DiscoverTitlesInput {
  title: string;
  level: ExperienceLevel;
  employmentType: EmploymentType;
}

/** RR-6: the other titles a target job goes by in US listings. */
export const discoverTitlesTask: ModelTask<DiscoverTitlesInput, { titles: TitleSuggestion[] }> = {
  name: 'roles.discoverTitles',
  promptVersion: 1,
  schemaVersion: 1,
  input: z.object({
    title: z.string().min(2).max(120),
    level: ExperienceLevelSchema,
    employmentType: EmploymentTypeSchema,
  }),
  output: z.object({ titles: z.array(TitleSuggestionSchema).min(1).max(MAX_TITLE_SUGGESTIONS) }),
  maxTokens: 8000,
  effort: 'low',
  system: [
    'You help a job seeker in the USA find the other job titles that employers use for the role they want.',
    `List between 5 and ${MAX_TITLE_SUGGESTIONS} alternate titles that US employers actually post for substantially the same work at the stated level and employment type.`,
    'Order them from closest match to loosest. Do not repeat the target title itself.',
    'Use the title as it would appear in a listing, including a level or "Intern" word only where employers normally include one.',
    'For each title give:',
    '- description: two or three plain sentences on the day-to-day work (under 600 characters).',
    '- typicalSeniority: who usually holds it, in a short phrase (under 140 characters).',
    '- differenceFromTarget: how it differs from the target title, or "Same role, different name" (under 400 characters).',
    'Do not include titles that need substantially more experience than the stated level.',
  ].join('\n'),
  prompt: ({ title, level, employmentType }) =>
    `Target title: ${title}\nLevel: ${LEVELS[level]}\nEmployment type: ${TYPES[employmentType]}`,
};
