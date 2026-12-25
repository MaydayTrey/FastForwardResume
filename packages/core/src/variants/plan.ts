import { InvestmentPlanSchema, VARIANTS_DEFAULT } from '@ffr/records';
import type { InvestmentPlan, InvestmentPlanRecord } from '@ffr/records';
import { z } from 'zod';
import { CoreError } from '../errors.ts';
import type { Clock, OwnerId, SettingsRepository } from '../ports.ts';

/**
 * RR-19: how much the user will invest and which parts of the resume a
 * roadmap may add to. Settings only; the roadmap that uses them comes later.
 */

export interface PlanDeps {
  settings: SettingsRepository;
  clock: Clock;
}

export const DEFAULT_PLAN: InvestmentPlan = {
  timeframe: { amount: 6, unit: 'months' },
  hoursPerWeek: 10,
  skills: true,
  education: { certification: true, bachelors: false, masters: false, college: '' },
  projects: true,
  // Decided in the spec: work experience is not proposed unless the user turns it on.
  workExperience: false,
  variants: VARIANTS_DEFAULT,
};

const KEY = 'investmentPlan';
const StoredSchema = z.object({ plan: InvestmentPlanSchema, savedAt: z.iso.datetime() });
const MAX_YEARS = 10;

function record(plan: InvestmentPlan, savedAt: string | null): InvestmentPlanRecord {
  const weeks = Math.max(1, Math.round(plan.timeframe.unit === 'years' ? plan.timeframe.amount * 52 : (plan.timeframe.amount * 52) / 12));
  return { plan, savedAt, weeks, totalHours: weeks * plan.hoursPerWeek };
}

export async function getInvestmentPlan(deps: Pick<PlanDeps, 'settings'>, ownerId: OwnerId): Promise<InvestmentPlanRecord> {
  const stored = StoredSchema.safeParse(await deps.settings.get(ownerId, KEY));
  return stored.success ? record(stored.data.plan, stored.data.savedAt) : record(DEFAULT_PLAN, null);
}

export async function saveInvestmentPlan(deps: PlanDeps, ownerId: OwnerId, input: InvestmentPlan): Promise<InvestmentPlanRecord> {
  const plan = InvestmentPlanSchema.parse(input);
  if (plan.timeframe.unit === 'years' && plan.timeframe.amount > MAX_YEARS) {
    throw new CoreError('invalid_settings', `The timeframe can be at most ${MAX_YEARS} years.`);
  }
  const education = plan.education.certification || plan.education.bachelors || plan.education.masters;
  if (!plan.skills && !education && !plan.projects && !plan.workExperience) {
    throw new CoreError('invalid_settings', 'Turn on at least one part of the resume that may change.');
  }
  const now = deps.clock();
  await deps.settings.set(ownerId, KEY, { plan, savedAt: now.toISOString() }, now);
  return record(plan, now.toISOString());
}
