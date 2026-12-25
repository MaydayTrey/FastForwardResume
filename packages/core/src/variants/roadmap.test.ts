import { describe, expect, it } from 'vitest';
import type { Addition, ListingRequirements } from '@ffr/records';
import { layOut, scoreListings, wilson } from './roadmap.ts';

const addition = (id: string, name: string, effortHours: number, prerequisites: string[] = []): Addition & { line: string } => ({ id, field: 'project', name, what: 'Do it.', effortHours, prerequisites, evidence: [{ key: 'skill|sql', name: 'SQL', kind: 'skill', listings: 1, required: 1, share: 1 }], fitsBudget: true, line: name });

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

describe('layOut', () => {
  it('puts an addition after the one it needs first and runs them end to end', () => {
    const plan = layOut({ additions: [addition('a1', 'Capstone pipeline', 25, ['SQL basics course done']), addition('a2', 'SQL basics course', 10)] }, 10, '2027-01-04');
    expect(plan.map((m) => [m.additionId, m.startWeek, m.endWeek, m.startDate, m.endDate])).toEqual([
      ['a2', 1, 1, '2027-01-04', '2027-01-10'],
      ['a1', 2, 4, '2027-01-11', '2027-01-31'],
    ]);
  });
});
