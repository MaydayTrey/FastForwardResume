import { describe, expect, it } from 'vitest';
import type { Addition, ListingRequirements } from '@ffr/records';
import { isGeneralTrait, isStandardCondition } from '../analysis/knockouts.ts';
import { layOut, scoreListings, variantResumeText, wilson } from './roadmap.ts';

const addition = (id: string, name: string, effortHours: number, prerequisites: string[] = []): Addition & { line: string; readAs: string; alternativeTo: null } => ({ alternativeTo: null, answers: [], readAs: '', id, field: 'project', name, what: 'Do it.', effortHours, prerequisites, evidence: [{ key: 'skill|sql', name: 'SQL', kind: 'skill', listings: 1, required: 1, share: 1 }], fitsBudget: true, line: name });

describe('wilson', () => {
  it('is wide for few listings and narrows with more', () => {
    expect(wilson(0, 0)).toEqual({ low: 0, high: 1 });
    const few = wilson(3, 3);
    const many = wilson(30, 30);
    expect(few.low).toBeLessThan(0.5);
    expect(many.low).toBeGreaterThan(0.85);
    expect(few.high).toBe(1);
  });
});

describe('scoreListings', () => {
  const record = (requirements: ListingRequirements['requirements']): ListingRequirements => ({ listingId: crypto.randomUUID(), extractedAt: '2026-12-24T00:00:00.000Z', minYearsExperience: null, requirements });
  it('counts required double, ignores knockouts and what the match never looked at, and leaves out listings it cannot judge', () => {
    const records = [
      record([{ kind: 'skill', name: 'SQL', importance: 'required', detail: '' }, { kind: 'skill', name: 'Airflow', importance: 'preferred', detail: '' }, { kind: 'knockout', name: 'US work authorization', importance: 'required', detail: '' }, { kind: 'skill', name: 'Rare thing', importance: 'required', detail: '' }]),
      record([{ kind: 'skill', name: 'Rare thing', importance: 'required', detail: '' }]),
    ];
    const score = scoreListings(records, new Map([['skill|sql', 'exact'], ['skill|airflow', 'missing']]), 0.65);
    expect(score).toMatchObject({ listings: 1, passes: 1, passRate: 1 });
    expect(score.coverage).toBeCloseTo(2 / 3);
    expect(scoreListings(records, new Map([['skill|sql', 'near'], ['skill|airflow', 'missing']]), 0.65).passes).toBe(0);
  });
});

describe('variantResumeText', () => {
  it('places each planned line in its own section and adds a section the resume lacks', () => {
    const resume = ['Ada', 'ada@example.com', '', 'Technical Skills', 'SQL, Python', '', 'Projects', '- Course planner', '', 'Education', 'BS Mathematics'].join('\n');
    const text = variantResumeText(resume, { additions: [{ ...addition('a1', 'Pipeline', 40), line: 'Scheduled pipeline into a warehouse' }, { ...addition('a2', 'Airflow', 20), field: 'skill', line: 'Airflow' }, { ...addition('a3', 'AWS CCP', 60), field: 'certification', line: 'AWS Certified Cloud Practitioner' }] });
    expect(text).toContain('Technical Skills\nSQL, Python\nAirflow\n\nProjects\n- Course planner\n- Scheduled pipeline into a warehouse\n\nEducation\nBS Mathematics\n\nCERTIFICATIONS\n- AWS Certified Cloud Practitioner');
    expect(text).not.toContain('ada@example.com');
  });
});

describe('scoring boilerplate', () => {
  it('leaves out standard conditions and counts general traits half', () => {
    const records: ListingRequirements[] = [{ listingId: crypto.randomUUID(), extractedAt: '2026-12-24T00:00:00.000Z', minYearsExperience: null, requirements: [
      { kind: 'skill', name: 'SQL', importance: 'preferred', detail: '' },
      { kind: 'skill', name: 'Communication', importance: 'preferred', detail: '' },
      { kind: 'certification', name: "Driver's License", importance: 'required', detail: '' },
    ] }];
    const score = scoreListings(records, new Map([['skill|sql', 'exact'], ['skill|communication', 'missing'], ["certification|driver's license", 'missing']]), 0.5);
    expect(score.coverage).toBeCloseTo(1 / 1.5);
  });
});

describe('boilerplate requirements', () => {
  it('tells standard conditions and general traits from concrete requirements', () => {
    expect(["Driver's License", 'Background check', 'US work authorization'].every(isStandardCondition)).toBe(true);
    expect(['Excel', 'OSHA 10', 'Databricks'].some(isStandardCondition)).toBe(false);
    expect(['Communication', 'Multitasking', 'Time Management', 'Teamwork'].every((n) => isGeneralTrait('skill', n))).toBe(true);
    expect(['Excel', 'Technical Communication', 'SAP', 'Presentation'].some((n) => isGeneralTrait('skill', n))).toBe(false);
  });
});

describe('layOut', () => {
  it('puts an addition after the one it needs first and runs them end to end', () => {
    const plan = layOut({ additions: [addition('a1', 'Capstone pipeline', 25, ['SQL basics course done']), addition('a2', 'SQL basics course', 10)] }, 10, '2027-01-04');
    expect(plan.map((m) => [m.additionId, m.startWeek, m.endWeek, m.startDate, m.endDate])).toEqual([
      ['a2', 1, 1, '2027-01-04', '2027-01-10'],
      ['a1', 2, 4, '2027-01-11', '2027-01-31'],
    ]);
  });
});
