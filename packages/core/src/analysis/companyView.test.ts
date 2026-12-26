import { describe, expect, it } from 'vitest';
import type { Application, Listing, ListingRequirements } from '@ffr/records';
import { buildCompanyView, MIN_APPLICATIONS, versionRates } from './companyView.ts';

const listing = (id: string, company: string, title: string) => ({ id, company, title }) as unknown as Listing;
const reqs = (listingId: string, names: [string, 'required' | 'preferred'][]) =>
  ({ listingId, minYearsExperience: null, requirements: names.map(([name, importance]) => ({ kind: 'skill', name, importance })) }) as unknown as ListingRequirements;
let n = 0;
const applied = (company: string, position: string, version: string, stages: string[]) =>
  ({
    id: `app-${++n}`, company: { name: company }, position: { title: position }, appliedOn: '2026-12-01', status: stages.at(-1) ?? 'applied',
    resume: { versionId: `v-${version}`, versionName: version, fileName: 'r.pdf' }, stages: [{ stage: 'applied' }, ...stages.map((stage) => ({ stage }))],
  }) as unknown as Application;

const LISTINGS = [listing('1', 'Globex', 'BDR'), listing('2', 'Globex, Inc.', 'BDR'), listing('3', 'Globex', 'Account Executive'), listing('4', 'Globex', 'Sales Operations Analyst'), listing('5', 'Initech', 'BDR')];
const RECORDS = [reqs('1', [['Salesforce', 'required'], ['Cold Calling', 'required']]), reqs('2', [['Salesforce', 'preferred']]), reqs('3', [['Salesforce', 'required'], ['Negotiation', 'required']]), reqs('5', [['HubSpot', 'required']])];
const APPS = [
  applied('Globex LLC', 'BDR', 'Base', ['interview']),
  applied('Globex', 'BDR', 'Base', ['rejected']),
  applied('Globex', 'Account Executive', 'Tailored', ['assessment', 'interview', 'offer']),
  applied('Initech', 'BDR', 'Base', ['interview']),
];

describe('one company (RR-46, RR-47)', () => {
  it('counts what the company asks for across every listing of it, however the name is spelt', () => {
    const view = buildCompanyView({ company: 'globex inc', role: '', listings: LISTINGS, records: RECORDS, applications: APPS });
    expect(view.company).toEqual({ key: 'globex', name: 'Globex' });
    // Four listings held, three read; Initech's are not counted.
    expect(view.asks).toMatchObject({ listings: 4, sampleSize: 3 });
    expect(view.asks.patterns.map((p) => [p.name, p.required, p.preferred])).toEqual([['Salesforce', 2, 1], ['Cold Calling', 1, 0], ['Negotiation', 1, 0]]);
    expect(view.roles).toEqual([{ title: 'BDR', listings: 2 }, { title: 'Account Executive', listings: 1 }, { title: 'Sales Operations Analyst', listings: 1 }]);
    expect(view.roleAsks).toBeNull();
    expect(view.applications).toMatchObject({ total: 3, responded: 2 });
    expect(view.worked.map((w) => [w.versionName, w.furthest, w.applications])).toEqual([['Tailored', 'offer', 1], ['Base', 'interview', 1]]);
  });

  it('narrows to one role there, beside the resumes that drew a response for it', () => {
    const view = buildCompanyView({ company: 'Globex', role: 'BDR', listings: LISTINGS, records: RECORDS, applications: APPS });
    expect(view.roleAsks).toMatchObject({ listings: 2, sampleSize: 2 });
    expect(view.roleAsks!.patterns.map((p) => p.name)).toEqual(['Salesforce', 'Cold Calling']);
    expect(view.applications).toMatchObject({ total: 2, responded: 1 });
    expect(view.worked).toEqual([{ versionId: 'v-Base', versionName: 'Base', applications: 1, furthest: 'interview', reached: { assessment: 0, interview: 1, offer: 0 } }]);
  });

  it('says plainly when there is nothing: no applications, or none that drew a response', () => {
    const none = buildCompanyView({ company: 'Initech', role: 'Account Executive', listings: LISTINGS, records: RECORDS, applications: APPS });
    expect(none.applications.total).toBe(0);
    expect(none.worked).toEqual([]);
    expect(none.roleAsks).toMatchObject({ listings: 0, sampleSize: 0 });
    const unknown = buildCompanyView({ company: '  ', role: '', listings: LISTINGS, records: RECORDS, applications: APPS });
    expect(unknown.asks.listings).toBe(0);
    expect(unknown.applications.total).toBe(0);
  });
});

describe('response rate per resume version (RR-31)', () => {
  it('gives counts and a range, and will not compare a version with too few applications', () => {
    const apps = [
      ...Array.from({ length: 6 }, (_, i) => applied('A', 'BDR', 'Base', i < 2 ? ['interview'] : i < 4 ? ['rejected'] : [])),
      ...Array.from({ length: MIN_APPLICATIONS - 1 }, () => applied('B', 'BDR', 'Tailored', ['offer'])),
    ];
    const rates = versionRates(apps);
    expect(rates).toMatchObject({ minApplications: MIN_APPLICATIONS, applications: 10 });
    const [base, tailored] = rates.versions;
    // The version with enough data comes first even though the other's rate is higher.
    expect(base).toMatchObject({ versionName: 'Base', applications: 6, responses: 2, waiting: 2, enough: true });
    expect(base!.rate).toBeCloseTo(1 / 3);
    expect(base!.low).toBeLessThan(0.15);
    expect(base!.high).toBeGreaterThan(0.6);
    expect(tailored).toMatchObject({ versionName: 'Tailored', applications: 4, responses: 4, enough: false });
    expect(versionRates([])).toMatchObject({ applications: 0, versions: [] });
  });
});
