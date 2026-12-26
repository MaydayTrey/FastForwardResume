import { describe, expect, it } from 'vitest';
import type { Listing, Target } from '@ffr/records';
import { memoryListings, memorySettings } from '../testing.ts';
import type { HttpJson } from '../listings/sources.ts';
import type { TargetRepository } from '../roles/ports.ts';
import { baselineFilter, baselineLines, companyBaseline, factsOf, gatheredCompanies, getCompanyPeople, getHiredBaseline, MIN_PEOPLE, monthOf, runCompanyPeople, runHiredBaseline, tally } from './hiredBaseline.ts';

const OWNER = '00000000-0000-4000-8000-000000000001';
const NOW = new Date('2026-12-25T12:00:00.000Z');
const target = { title: 'business development representative', chosenTitles: ['Sales Development Representative'] } as Target;
const TITLES = [target.title, ...target.chosenTitles];

// Shaped like the dataset's records (field names from the capped probe of 25 December 2026). The people are made up.
const person = (over: Record<string, unknown> = {}) => ({
  name: 'Pat Example',
  url: 'https://www.linkedin.com/in/pat-example',
  experience: [
    { title: 'Account Executive', company: 'Globex', start_date: 'Mar 2026', end_date: 'Present' },
    { title: 'Business Development Representative', company: 'Globex', start_date: 'Jun 2024', end_date: 'Mar 2026' },
    { title: 'Sales Intern', company: 'Initech', start_date: 'Jun 2023', end_date: 'Aug 2023' },
    { title: 'Barista', company: 'Cafe', start_date: 'Sep 2021', end_date: 'May 2023' },
  ],
  education: [{ title: 'State University', start_year: '2020', end_year: '2024' }],
  certifications: [{ title: 'Some certificate' }],
  ...over,
});

describe('what a person had when they started the job (RR-51)', () => {
  it('reads months, and nothing from "Present"', () => {
    expect(monthOf('Jun 2024')).toBe(2024 * 12 + 5);
    expect(monthOf('2024')).toBe(2024 * 12);
    expect(monthOf('Present')).toBeNull();
  });

  it('cuts the profile off at the start of the job: later roles are ignored', () => {
    const facts = factsOf(person(), TITLES)!;
    expect(facts.priorTitles).toEqual(['sales intern', 'barista']);
    expect(facts.priorTitles).not.toContain('account executive');
    expect(facts).toMatchObject({ dated: true, internship: true, monthsBefore: 33, education: true, studying: false, yearsAfterStudy: 0 });
    expect(facts.kinds.sort()).toEqual(['customer service, retail or hospitality', 'sales']);
    // Sales Intern: 2 months; Barista: 20 months.
    expect(facts.tenureMonths).toBe(11);
  });

  it('takes the FIRST time they held the job, so an earlier job with the same title is not counted as before it', () => {
    const twice = factsOf(person({ experience: [
      { title: 'Business Development Representative', company: 'Second', start_date: 'Jan 2026' },
      { title: 'Business Development Representative', company: 'First', start_date: 'Jan 2024', end_date: 'Dec 2025' },
      { title: 'Cashier', company: 'Shop', start_date: 'Jan 2022', end_date: 'Dec 2023' },
    ], education: [{ title: 'A college', degree: 'Bachelor of Arts', field: 'Communications', end_year: '2023' }, { title: 'A college', degree: 'MBA', end_year: '2027' }] }), TITLES)!;
    expect(twice.priorTitles).toEqual(['cashier']);
    expect(twice.degree).toBe('a bachelor’s degree');
    expect(twice.studyFields).toEqual(['communications']);
    const undated = factsOf(person({ experience: [{ title: 'Sales Development Representative' }, { title: 'Business Development Representative' }, { title: 'Server' }] }), TITLES)!;
    expect(undated.priorTitles).toEqual(['server']);
  });

  it('uses the order the profile lists jobs in when there are no dates, opens out several roles at one company, and skips a profile without the job', () => {
    const undated = factsOf(person({ experience: [{ title: 'Sales Development Representative' }, { title: 'Server' }] }), TITLES)!;
    expect(undated).toMatchObject({ dated: false, priorTitles: ['server'], monthsBefore: null, studying: null });
    const grouped = factsOf(person({ experience: [{ company: 'Globex', positions: [{ title: 'Manager', start_date: 'Jan 2026' }, { title: 'Business Development Representative', start_date: 'Jan 2025' }] }, { title: 'Cashier', start_date: 'Jan 2023' }] }), TITLES)!;
    expect(grouped.priorTitles).toEqual(['cashier']);
    expect(factsOf(person({ experience: [{ title: 'Engineer' }] }), TITLES)).toBeNull();
  });

  it('counts across the group and keeps only titles several people share', () => {
    const group = [...Array.from({ length: 9 }, () => factsOf(person(), TITLES)!), factsOf(person({ experience: [{ title: 'Business Development Representative', start_date: 'Jan 2025' }, { title: 'Rare Job Nobody Else Had', start_date: 'Jan 2024' }], certifications: [] }), TITLES)!];
    const stats = tally(group);
    expect(stats).toMatchObject({ people: 10, dated: 10, priorRolesMedian: 2, priorInternship: 9, educationListed: 10, yearsAfterStudyMedian: 0 });
    expect(stats.priorTitles.map((t) => t.title)).toEqual(['Barista', 'Sales Intern']);
    expect(stats.listedNow.certifications).toBe(9);
    expect(stats.priorKinds[0]).toEqual({ kind: 'customer service, retail or hospitality', people: 9 });
    expect(stats.certificates).toEqual([{ name: 'Some Certificate', people: 9 }]);
    expect(stats.tenureMonthsMedian).toBe(11);
    expect(baselineLines(stats).join(' ')).toMatch(/Kinds of earlier jobs: .*sales \(9 of 10\)/);
    expect(baselineLines(stats).join(' ')).toMatch(/9 of 10 had held an internship/);
  });

  it('asks only about the companies in the listings, in the US, for the titles', () => {
    const filter = baselineFilter(target, ['Globex', 'Initech']);
    expect(filter.filters[0]).toEqual({ name: 'country_code', operator: '=', value: 'US' });
    expect(filter.filters[1]).toEqual({ name: 'current_company_name', operator: 'in', value: ['Globex', 'Initech'] });
    expect(filter.filters[2]).toEqual({ name: 'experience', operator: 'includes', value: ['Business Development Representative', 'Sales Development Representative'] });
    expect(baselineFilter(target, ['Globex'], 'about').filters[2]).toMatchObject({ name: 'about' });
  });
});

describe('gathering the baseline', () => {
  const listing = (company: string): Listing => ({ id: crypto.randomUUID(), title: 'BDR', company, link: '', location: '', arrangement: null, text: 'x'.repeat(300), origin: 'collected', sourceFileName: '', source: 'greenhouse', applyLink: '', postedOn: null, level: null, employmentType: null, addedAt: NOW.toISOString(), search: target.title });

  async function setup(rows: unknown[]) {
    const listings = memoryListings();
    await listings.create(OWNER, listing('Globex'), 'a');
    const settings = memorySettings();
    const calls: { url: string; body: unknown; keep: unknown }[] = [];
    const http: HttpJson = {
      getJson: async (url, body, keep) => {
        calls.push({ url, body, keep });
        if (url.includes('/filter')) return { snapshot_id: 's_abc123' };
        if (url.includes('/download')) return rows;
        return { status: 'ready', dataset_size: rows.length, cost: 0 };
      },
    };
    const deps = { listings, settings, http, clock: () => NOW, targets: { get: async () => target } as unknown as TargetRepository, hasBrightDataKey: async () => true };
    return { deps, settings, calls };
  }

  it('sends one capped request, keeps counts only, and does not buy again within a month', async () => {
    const { deps, settings, calls } = await setup(Array.from({ length: 12 }, () => person()));
    const state = await runHiredBaseline(deps, OWNER);
    const sent = calls.filter((c) => c.url.includes('/filter'));
    expect(sent).toHaveLength(1);
    expect(sent[0]!.url).toContain('records_limit=25');
    expect(sent[0]!.body).toMatchObject({ records_limit: 25 });
    expect(calls.every((c) => c.keep === 'never')).toBe(true);
    expect(state.baseline?.stats?.people).toBe(12);
    const kept = JSON.stringify(await settings.get(OWNER, 'hiredBaseline'));
    expect(kept).not.toMatch(/Pat|Example|linkedin\.com|Globex|Initech|State University|2024/);
    expect(state.blocked).toMatch(/not bought again/);
    expect(state.outdated).toBe(false);
    // Counts made an older way may be gathered once more.
    await settings.set(OWNER, 'hiredBaseline', { ...(await settings.get(OWNER, 'hiredBaseline') as object), method: 1 }, NOW);
    expect(await getHiredBaseline(deps, OWNER)).toMatchObject({ blocked: '', outdated: true });
    await settings.set(OWNER, 'hiredBaseline', state.baseline!, NOW);
    await expect(runHiredBaseline(deps, OWNER)).rejects.toMatchObject({ code: 'invalid_settings' });
    expect(calls.filter((c) => c.url.includes('/filter'))).toHaveLength(1);
  });

  it('asks a second way only when the first is refused or matches nobody, and never buys twice', async () => {
    const { deps, calls } = await setup(Array.from({ length: 12 }, () => person()));
    const inner = deps.http.getJson;
    deps.http.getJson = async (url, body, keep) => {
      if (url.includes('/filter') && JSON.stringify(body).includes('"name":"experience"')) { calls.push({ url, body, keep }); throw new Error('The source answered with an error (400): unsupported filters: experience'); }
      return inner(url, body, keep);
    };
    const state = await runHiredBaseline(deps, OWNER);
    expect(calls.filter((c) => c.url.includes('/filter'))).toHaveLength(2);
    expect(calls.filter((c) => c.url.includes('/download'))).toHaveLength(1);
    expect(state.baseline).toMatchObject({ via: 'about', returned: 12 });
  });

  it('shows nothing when fewer people than the minimum had the job', async () => {
    const { deps } = await setup(Array.from({ length: MIN_PEOPLE - 1 }, () => person()));
    const state = await runHiredBaseline(deps, OWNER);
    expect(state.baseline).toMatchObject({ returned: MIN_PEOPLE - 1, stats: null });
    expect(state.lines).toEqual([]);
  });

  it('will not run without a key or without listings', async () => {
    const { deps } = await setup([]);
    expect((await getHiredBaseline({ ...deps, hasBrightDataKey: async () => false }, OWNER)).blocked).toMatch(/key/);
    expect((await getHiredBaseline({ ...deps, listings: memoryListings() }, OWNER)).blocked).toMatch(/Collect some listings/);
  });
});

describe('gathering for one company (Sprint 11)', () => {
  const listing = (company: string): Listing => ({ id: crypto.randomUUID(), title: 'BDR', company, link: '', location: '', arrangement: null, text: 'x'.repeat(300), origin: 'collected', sourceFileName: '', source: 'greenhouse', applyLink: '', postedOn: null } as unknown as Listing);
  async function setup(rows: unknown[]) {
    const listings = memoryListings();
    await listings.create(OWNER, listing('Globex, Inc.'), 'a');
    await listings.create(OWNER, listing('Globex'), 'b');
    await listings.create(OWNER, listing('Globex'), 'c');
    await listings.create(OWNER, listing('Initech'), 'd');
    const settings = memorySettings();
    const calls: { url: string; body: unknown; keep: unknown }[] = [];
    const http: HttpJson = {
      getJson: async (url, body, keep) => {
        calls.push({ url, body, keep });
        if (url.includes('/filter')) return { snapshot_id: 's_abc123' };
        if (url.includes('/download')) return rows;
        return { status: 'ready', dataset_size: rows.length, cost: 0 };
      },
    };
    const deps = { listings, settings, http, clock: () => NOW, targets: { get: async () => target } as unknown as TargetRepository, hasBrightDataKey: async () => true };
    return { deps, settings, calls };
  }

  it('sends one capped request naming only that company, and keeps counts under it', async () => {
    const { deps, settings, calls } = await setup(Array.from({ length: 12 }, () => person()));
    const state = await runCompanyPeople(deps, OWNER, 'globex inc');
    const sent = calls.filter((c) => c.url.includes('/filter'));
    expect(sent).toHaveLength(1);
    expect(sent[0]!.url).toContain('records_limit=25');
    expect(sent[0]!.body).toMatchObject({ records_limit: 25 });
    // The spelling most of the user's listings use, and no other company.
    expect(JSON.stringify(sent[0]!.body)).toContain('"current_company_name","operator":"in","value":["Globex"]');
    expect(JSON.stringify(sent[0]!.body)).not.toContain('Initech');
    expect(calls.every((c) => c.keep === 'never')).toBe(true);
    expect(state).toMatchObject({ company: 'Globex', limit: 25, minPeople: MIN_PEOPLE });
    expect(state.baseline?.stats?.people).toBe(12);
    expect(state.lines.length).toBeGreaterThan(3);
    // Nothing about any person is kept: the company is the one asked about.
    const kept = JSON.stringify(await settings.get(OWNER, 'hiredByCompany'));
    expect(kept).not.toMatch(/Pat|Example|linkedin\.com|Initech|State University/);
    expect(await companyBaseline(deps, OWNER, 'Globex LLC')).toMatchObject({ company: 'Globex' });
    expect([...(await gatheredCompanies(deps, OWNER))]).toEqual([['globex', 12]]);
    // Not bought again within a month, and the all-companies answer is untouched.
    expect(state.blocked).toMatch(/not bought again/);
    await expect(runCompanyPeople(deps, OWNER, 'Globex')).rejects.toMatchObject({ code: 'invalid_settings' });
    expect(calls.filter((c) => c.url.includes('/filter'))).toHaveLength(1);
    expect(await settings.get(OWNER, 'hiredBaseline')).toBeUndefined();
    expect((await getCompanyPeople(deps, OWNER, 'Initech')).blocked).toBe('');
  });

  it('refuses a company the user holds no listings for, and shows nothing below the minimum', async () => {
    const { deps, calls } = await setup(Array.from({ length: MIN_PEOPLE - 1 }, () => person()));
    await expect(runCompanyPeople(deps, OWNER, 'Umbrella')).rejects.toMatchObject({ code: 'invalid_settings' });
    expect(calls).toHaveLength(0);
    const state = await runCompanyPeople(deps, OWNER, 'Initech');
    expect(state.baseline).toMatchObject({ company: 'Initech', returned: MIN_PEOPLE - 1, stats: null });
    expect(state.lines).toEqual([]);
  });
});
