import { z } from 'zod';
import { EmploymentTypeSchema, ExperienceLevelSchema, RoleSummarySchema } from '@ffr/records';
import type { EmploymentType, ExperienceLevel, RoleSummary } from '@ffr/records';
import { CoreError } from '../errors.ts';
import { runModelTask } from '../model/runModelTask.ts';
import type { ModelDeps, ModelTask } from '../model/runModelTask.ts';
import type { Clock, OwnerId, SettingsRepository } from '../ports.ts';
import type { TargetRepository } from './ports.ts';

/**
 * RR-8: a plain summary of the target role at the chosen level: what the work
 * is day to day and what employers typically ask for. Sent: the title, level
 * and employment type, nothing about the user. General knowledge, labelled as
 * such; the Patterns page says what the user's own listings ask for.
 */
const KEY = 'roleSummary';
const LEVELS: Record<ExperienceLevel, string> = { entry: 'entry level, no prior professional experience', junior: 'junior, about one to two years of experience', mid: 'mid level', senior: 'senior' };
const TYPES: Record<EmploymentType, string> = { full_time: 'full-time', part_time: 'part-time', internship: 'internship' };

interface SummaryInput {
  title: string;
  level: ExperienceLevel;
  employmentType: EmploymentType;
}
const SummaryOutputSchema = RoleSummarySchema.pick({ summary: true, dayToDay: true, requirements: true });

export const summariseRoleTask: ModelTask<SummaryInput, z.infer<typeof SummaryOutputSchema>> = {
  name: 'roles.summarise',
  promptVersion: 1,
  schemaVersion: 1,
  input: z.object({ title: z.string().min(2).max(160), level: ExperienceLevelSchema, employmentType: EmploymentTypeSchema }),
  output: SummaryOutputSchema,
  maxTokens: 3000,
  effort: 'low',
  system: [
    'You explain a job to someone in the USA who is thinking of applying for it, often for their first job. Write plainly, for a reader who has never done the work. No jargon without a few words saying what it means.',
    'Describe the role at exactly the stated level and employment type: what an intern or entry-level person in it does, not what a senior one does.',
    'summary: three or four sentences on what the job is for and where it sits in a company (under 600 characters).',
    'dayToDay: four to six short lines, each one thing the person actually does in an ordinary week, starting with a verb.',
    'requirements: four to seven short lines, each one thing US employers typically ask for at this level: education, skills, tools, experience. Say "often" or "sometimes" where it is not universal. Do not invent figures.',
    'Do not mention pay. Do not name particular companies.',
  ].join('\n'),
  prompt: ({ title, level, employmentType }) => `Role: ${title}\nLevel: ${LEVELS[level]}\nEmployment type: ${TYPES[employmentType]}`,
};

export interface RoleSummaryDeps {
  targets: TargetRepository;
  settings: SettingsRepository;
  clock: Clock;
}

/** The summary written for the current target, or null: one written for another title, level or type is not shown. */
export async function getRoleSummary(deps: Pick<RoleSummaryDeps, 'targets' | 'settings'>, ownerId: OwnerId): Promise<RoleSummary | null> {
  const [target, kept] = await Promise.all([deps.targets.get(ownerId), deps.settings.get(ownerId, KEY)]);
  const parsed = RoleSummarySchema.safeParse(kept);
  if (!target || !parsed.success) return null;
  const s = parsed.data;
  return s.title.trim().toLowerCase() === target.title.trim().toLowerCase() && s.level === target.level && s.employmentType === target.employmentType ? s : null;
}

export async function writeRoleSummary(deps: RoleSummaryDeps, model: ModelDeps, ownerId: OwnerId): Promise<RoleSummary> {
  const target = await deps.targets.get(ownerId);
  if (!target) throw new CoreError('target_missing', 'Set your target role first.');
  const { output } = await runModelTask(model, ownerId, summariseRoleTask, { title: target.title, level: target.level, employmentType: target.employmentType });
  const summary: RoleSummary = { ...output, title: target.title, level: target.level, employmentType: target.employmentType, writtenAt: deps.clock().toISOString() };
  await deps.settings.set(ownerId, KEY, summary, deps.clock());
  return summary;
}
