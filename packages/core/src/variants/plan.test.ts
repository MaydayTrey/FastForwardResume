import { describe, expect, it } from 'vitest';
import { memorySettings } from '../testing.ts';
import { DEFAULT_PLAN, getInvestmentPlan, saveInvestmentPlan } from './plan.ts';

const OWNER = 'owner-1';
const NOW = new Date('2026-12-24T12:00:00.000Z');

describe('investment and what may change (RR-19)', () => {
  it('starts with six variants and work experience off', async () => {
    const deps = { settings: memorySettings(), clock: () => NOW };
    const record = await getInvestmentPlan(deps, OWNER);
    expect(record.savedAt).toBeNull();
    expect(record.plan).toMatchObject({ variants: 6, workExperience: false, skills: true, projects: true, hoursPerWeek: 10, timeframe: { amount: 6, unit: 'months' } });
    expect(record).toMatchObject({ weeks: 26, totalHours: 260 });
  });

  it('saves a timeframe in months or years with hours per week, and works out the total', async () => {
    const deps = { settings: memorySettings(), clock: () => NOW };
    const saved = await saveInvestmentPlan(deps, OWNER, { ...DEFAULT_PLAN, timeframe: { amount: 2, unit: 'years' }, hoursPerWeek: 15, workExperience: true, variants: 10, education: { certification: true, bachelors: true, masters: false, college: '  Austin Community College ' } });
    expect(saved).toMatchObject({ weeks: 104, totalHours: 1560, savedAt: NOW.toISOString() });
    expect((await getInvestmentPlan(deps, OWNER)).plan).toMatchObject({ workExperience: true, variants: 10, education: { bachelors: true, college: 'Austin Community College' } });
    expect((await getInvestmentPlan(deps, 'someone-else')).savedAt).toBeNull();
  });

  it('refuses fewer than three or more than ten variants, no hours, and nothing allowed to change', async () => {
    const deps = { settings: memorySettings(), clock: () => NOW };
    for (const variants of [2, 11]) await expect(saveInvestmentPlan(deps, OWNER, { ...DEFAULT_PLAN, variants })).rejects.toThrow();
    await expect(saveInvestmentPlan(deps, OWNER, { ...DEFAULT_PLAN, hoursPerWeek: 0 })).rejects.toThrow();
    await expect(saveInvestmentPlan(deps, OWNER, { ...DEFAULT_PLAN, timeframe: { amount: 11, unit: 'years' } })).rejects.toMatchObject({ code: 'invalid_settings' });
    await expect(
      saveInvestmentPlan(deps, OWNER, { ...DEFAULT_PLAN, skills: false, projects: false, education: { certification: false, bachelors: false, masters: false, college: '' } }),
    ).rejects.toMatchObject({ code: 'invalid_settings' });
    expect((await getInvestmentPlan(deps, OWNER)).savedAt).toBeNull();
  });
});
