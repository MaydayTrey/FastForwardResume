import { describe, expect, it } from 'vitest';
import type { Target } from '@ffr/records';
import { memoryBoards, memoryListings, memoryTargets, stubHttp } from '../testing.ts';
import { classifyLevel, classifyType, fitsTarget, titleMatches, usStatus } from './classify.ts';
import { addBoard, collectListings, listBoards, removeBoard } from './collect.ts';
import { addListing } from './intake.ts';
import { boardUrl, himalayasUrl, parseBoardUrl, readBoard, readHimalayas } from './sources.ts';

const OWNER = 'owner-1';
const NOW = new Date('2026-12-24T12:00:00.000Z');
const TARGET: Target = { title: 'Data Analyst', level: 'entry', employmentType: 'full_time', arrangements: ['remote', 'hybrid'], location: '', suggestedTitles: [], chosenTitles: ['Business Intelligence Analyst'], updatedAt: NOW.toISOString() };

const GREENHOUSE = {
  jobs: [
    { id: 1, title: 'Data Analyst', company_name: 'Globex', location: { name: 'Austin, TX' }, offices: [{ name: 'US' }], absolute_url: 'https://boards.greenhouse.io/globex/jobs/1', first_published: '2026-12-01T10:00:00-05:00', content: '&lt;h2&gt;About&lt;/h2&gt;&lt;p&gt;Write SQL &amp;amp; build dashboards. Hybrid schedule. 0-2 years of experience.&lt;/p&gt;' },
    { id: 2, title: 'Senior Data Analyst', company_name: 'Globex', location: { name: 'New York, NY' }, absolute_url: 'https://boards.greenhouse.io/globex/jobs/2', content: 'Lead analysis.' },
    { id: 3, title: 'Data Analyst', company_name: 'Globex', location: { name: 'London, UK' }, absolute_url: 'https://boards.greenhouse.io/globex/jobs/3', content: 'UK role.' },
    { id: 4, title: 'Account Executive', company_name: 'Globex', location: { name: 'Remote - US' }, absolute_url: 'https://boards.greenhouse.io/globex/jobs/4', content: 'Sell.' },
    { id: 5, title: 'Data Analyst Intern', company_name: 'Globex', location: { name: 'Austin, TX' }, absolute_url: 'https://boards.greenhouse.io/globex/jobs/5', content: 'Summer internship.' },
    { id: 6, title: 'No link', company_name: 'Globex', location: { name: 'Austin, TX' } },
  ],
};
const LEVER = [
  { id: 'a', text: 'Business Intelligence Analyst, New Grad', categories: { commitment: 'Full-time', location: 'Denver, CO' }, country: 'US', workplaceType: 'remote', createdAt: 1796000000000, descriptionPlain: 'Build reports.', lists: [{ text: 'Requirements', content: '<li>SQL</li><li>Tableau</li>' }], additionalPlain: 'Equal opportunity.', hostedUrl: 'https://jobs.lever.co/initech/a', applyUrl: 'https://jobs.lever.co/initech/a/apply' },
  { id: 'b', text: 'Data Analyst', categories: { commitment: 'Full-time', location: 'Singapore' }, country: 'SG', workplaceType: 'hybrid', hostedUrl: 'https://jobs.lever.co/initech/b', descriptionPlain: 'x' },
  { id: 'c', text: 'Data Analyst', categories: { commitment: 'Full-time', location: 'Chicago, IL' }, country: 'US', workplaceType: 'on-site', hostedUrl: 'https://jobs.lever.co/initech/c', descriptionPlain: 'In the office five days.' },
];
const ASHBY = {
  jobs: [
    { id: 'x', title: 'Junior Data Analyst', employmentType: 'FullTime', location: 'Remote', isRemote: true, isListed: true, workplaceType: 'Remote', address: { postalAddress: { addressCountry: 'United States' } }, publishedAt: '2026-12-10T00:00:00.000+00:00', jobUrl: 'https://jobs.ashbyhq.com/hooli/x', applyUrl: 'https://jobs.ashbyhq.com/hooli/x/application', descriptionPlain: 'Analyse product data.' },
    { id: 'y', title: 'Data Analyst', employmentType: 'Intern', location: 'Remote', isRemote: true, address: { postalAddress: { addressCountry: 'United States' } }, jobUrl: 'https://jobs.ashbyhq.com/hooli/y', descriptionPlain: 'Intern.' },
    { id: 'z', title: 'Data Analyst', employmentType: 'FullTime', isListed: false, jobUrl: 'https://jobs.ashbyhq.com/hooli/z', descriptionPlain: 'Hidden.' },
  ],
};
const HIMALAYAS = {
  jobs: [
    { title: 'Remote Data Analyst', companyName: 'Wonka', employmentType: 'Full Time', seniority: ['Entry-level'], locationRestrictions: ['United States', 'Canada'], description: '<p>Clean data.</p><ul><li>Excel</li></ul>', pubDate: 1796758252, applicationLink: 'https://himalayas.app/companies/wonka/jobs/remote-data-analyst', guid: 'https://himalayas.app/companies/wonka/jobs/remote-data-analyst' },
    { title: 'Data Analyst', companyName: 'Siegen', employmentType: 'Full Time', seniority: ['Entry-level'], locationRestrictions: ['Australia'], description: 'x', applicationLink: 'https://himalayas.app/companies/siegen/jobs/da' },
    { title: 'Data Analyst', companyName: 'Globex, Inc.', employmentType: 'Full Time', seniority: ['Entry-level'], locationRestrictions: [], description: 'Same job as the employer board.', applicationLink: 'https://himalayas.app/companies/globex/jobs/da' },
    { title: 'Data Analyst', companyName: 'Stark', employmentType: 'Full Time', seniority: ['Senior', 'Mid-level'], locationRestrictions: ['United States'], description: 'x', applicationLink: 'https://himalayas.app/companies/stark/jobs/da' },
  ],
};

function setup(pages: Record<string, unknown> = {}) {
  let n = 0;
  const targets = memoryTargets();
  const http = stubHttp({
    [boardUrl('greenhouse', 'globex')]: GREENHOUSE,
    [boardUrl('lever', 'initech')]: LEVER,
    [boardUrl('ashby', 'hooli')]: ASHBY,
    [himalayasUrl('Data Analyst', TARGET, 1)]: HIMALAYAS,
    [himalayasUrl('Business Intelligence Analyst', TARGET, 1)]: { jobs: [] },
    ...pages,
  });
  const deps = { listings: memoryListings(), boards: memoryBoards(), targets, http, extractor: { extract: async () => '' }, clock: () => NOW, newId: () => `00000000-0000-4000-8000-${String(++n).padStart(12, '0')}` };
  return { deps, http, targets };
}

describe('reading a listing by rule (RR-10)', () => {
  it('matches a listing title against the wanted titles, ignoring level and season words', () => {
    const wanted = ['Data Analyst', 'Business Intelligence Analyst'];
    expect(titleMatches('Senior Data Analyst, Payments', wanted)).toBe(true);
    expect(titleMatches('Data Analyst Intern - Summer 2027', wanted)).toBe(true);
    expect(titleMatches('Analyst, Data & Insights', wanted)).toBe(true);
    expect(titleMatches('Business Intelligence Analysts', wanted)).toBe(true);
    expect(titleMatches('Business Analyst', wanted)).toBe(false);
    expect(titleMatches('Data Engineer', wanted)).toBe(false);
    expect(titleMatches('Anything', ['Intern'])).toBe(false);
  });

  it('reads level from the title, then from the years asked for', () => {
    expect(classifyLevel('Senior Data Analyst')).toBe('senior');
    expect(classifyLevel('Data Analyst Intern')).toBe('entry');
    expect(classifyLevel('Data Analyst, New Grad')).toBe('entry');
    expect(classifyLevel('Junior Data Analyst')).toBe('junior');
    expect(classifyLevel('Data Analyst II')).toBe('mid');
    expect(classifyLevel('Data Analyst', 'You have 5+ years of experience.')).toBe('mid');
    expect(classifyLevel('Data Analyst', 'We ask for 1-2 years of experience, or 3 years in support.')).toBe('junior');
    expect(classifyLevel('Data Analyst', 'No experience required.')).toBe('entry');
    expect(classifyLevel('Data Analyst', 'We were founded 12 years ago.')).toBe('senior'); // a known weakness of the rule
    expect(classifyLevel('Data Analyst', 'Great team.')).toBeNull();
  });

  it('reads employment type and whether a place is in the USA', () => {
    expect(classifyType('Data Analyst Intern')).toBe('internship');
    expect(classifyType('Analyst', 'Part-time')).toBe('part_time');
    expect(classifyType('Analyst', 'Full Time')).toBe('full_time');
    expect(classifyType('Analyst')).toBeNull();
    expect(usStatus('Austin, TX')).toBe('yes');
    expect(usStatus('Remote - US')).toBe('yes');
    expect(usStatus('New York')).toBe('yes');
    expect(usStatus('London, UK')).toBe('no');
    expect(usStatus('Remote')).toBe('unknown');
    expect(usStatus('')).toBe('unknown');
  });

  it('does not hold against a listing what it does not say, except for internships and part-time', () => {
    const open = { title: 'Data Analyst', level: null, employmentType: null, arrangement: null, us: 'unknown' as const };
    expect(fitsTarget(open, TARGET, ['Data Analyst'])).toBe(true);
    expect(fitsTarget({ ...open, level: 'junior' }, TARGET, ['Data Analyst'])).toBe(true);
    expect(fitsTarget({ ...open, level: 'mid' }, TARGET, ['Data Analyst'])).toBe(false);
    expect(fitsTarget({ ...open, arrangement: 'on_site' }, TARGET, ['Data Analyst'])).toBe(false);
    expect(fitsTarget({ ...open, employmentType: 'internship' }, TARGET, ['Data Analyst'])).toBe(false);
    expect(fitsTarget(open, { ...TARGET, employmentType: 'internship' }, ['Data Analyst'])).toBe(false);
    expect(fitsTarget({ ...open, employmentType: 'internship' }, { ...TARGET, employmentType: 'internship' }, ['Data Analyst'])).toBe(true);
  });
});

describe('source adapters (RR-10)', () => {
  it('recognises careers-page addresses and nothing else', () => {
    expect(parseBoardUrl('https://boards.greenhouse.io/globex/jobs/123')).toEqual({ source: 'greenhouse', token: 'globex' });
    expect(parseBoardUrl('job-boards.greenhouse.io/globex')).toEqual({ source: 'greenhouse', token: 'globex' });
    expect(parseBoardUrl('https://boards.greenhouse.io/embed/job_board?for=globex')).toEqual({ source: 'greenhouse', token: 'globex' });
    expect(parseBoardUrl('https://jobs.lever.co/initech/abc-123/apply')).toEqual({ source: 'lever', token: 'initech' });
    expect(parseBoardUrl('https://jobs.ashbyhq.com/hooli')).toEqual({ source: 'ashby', token: 'hooli' });
    for (const bad of ['https://www.linkedin.com/jobs/view/1', 'https://boards.greenhouse.io/', 'https://evil.example/boards.greenhouse.io/x', 'not a url', 'https://jobs.lever.co/a%2F..%2Fb']) {
      expect(parseBoardUrl(bad), bad).toBeUndefined();
    }
  });

  it('reads a Greenhouse board, unescaping its description', () => {
    const rows = readBoard('greenhouse', 'globex', GREENHOUSE);
    expect(rows).toHaveLength(5);
    expect(rows[0]).toMatchObject({ source: 'greenhouse', sourceListingId: '1', title: 'Data Analyst', company: 'Globex', link: 'https://boards.greenhouse.io/globex/jobs/1', location: 'Austin, TX', us: 'yes', arrangement: 'hybrid', level: 'entry', employmentType: null, postedOn: '2026-12-01' });
    expect(rows[0]!.text).toContain('Write SQL & build dashboards.');
    expect(rows[0]!.text).not.toMatch(/<|&lt;|&amp;/);
    expect(rows[2]!.us).toBe('no');
  });

  it('reads Lever and Ashby boards with their stated type, place and arrangement', () => {
    const lever = readBoard('lever', 'initech', LEVER);
    expect(lever[0]).toMatchObject({ title: 'Business Intelligence Analyst, New Grad', company: 'Initech', us: 'yes', arrangement: 'remote', employmentType: 'full_time', level: 'entry', applyLink: 'https://jobs.lever.co/initech/a/apply', postedOn: '2026-11-30' });
    expect(lever[0]!.text).toContain('Requirements');
    expect(lever[0]!.text).toContain('Tableau');
    expect(lever[1]!.us).toBe('no');
    expect(lever[2]!.arrangement).toBe('on_site');
    const ashby = readBoard('ashby', 'hooli', ASHBY);
    expect(ashby.map((r) => [r.title, r.employmentType, r.arrangement, r.us, r.level])).toEqual([
      ['Junior Data Analyst', 'full_time', 'remote', 'yes', 'junior'],
      ['Data Analyst', 'internship', 'remote', 'yes', 'entry'],
    ]);
  });

  it('reads Himalayas results, keeping its own link for Apply', () => {
    const rows = readHimalayas(HIMALAYAS);
    expect(rows[0]).toMatchObject({ source: 'himalayas', company: 'Wonka', arrangement: 'remote', us: 'yes', level: 'entry', employmentType: 'full_time', postedOn: '2026-12-08' });
    expect(rows[0]!.applyLink).toBe(rows[0]!.link);
    expect(rows[0]!.text).toContain('- Excel');
    expect(rows.map((r) => r.us)).toEqual(['yes', 'no', 'unknown', 'yes']);
    expect(himalayasUrl('Data Analyst', TARGET, 2)).toBe('https://himalayas.app/jobs/api/search?q=Data+Analyst&country=US&seniority=Entry-level&employment_type=Full+Time&page=2');
  });

  it('survives answers that are not what was expected', () => {
    expect(readBoard('greenhouse', 'x', null)).toEqual([]);
    expect(readBoard('lever', 'x', { error: 'nope' })).toEqual([]);
    expect(readBoard('ashby', 'x', { jobs: [null, 5, { title: 'T' }] })).toEqual([]);
    expect(readHimalayas('text')).toEqual([]);
  });
});

describe('company boards (RR-10)', () => {
  it('adds a company after reading its board once, and refuses what it cannot read', async () => {
    const { deps, http } = setup();
    const board = await addBoard(deps, OWNER, 'https://boards.greenhouse.io/globex/jobs/1');
    expect(board).toMatchObject({ source: 'greenhouse', token: 'globex', company: 'Globex', lastFetchedAt: null });
    expect(http.requests).toEqual([boardUrl('greenhouse', 'globex')]);
    await expect(addBoard(deps, OWNER, 'boards.greenhouse.io/GLOBEX')).rejects.toMatchObject({ code: 'duplicate_board' });
    await expect(addBoard(deps, OWNER, 'https://www.indeed.com/cmp/globex')).rejects.toMatchObject({ code: 'invalid_board' });
    await expect(addBoard(deps, OWNER, 'https://jobs.lever.co/nobody')).rejects.toMatchObject({ code: 'source_unavailable' });
    expect(await listBoards(deps, OWNER)).toHaveLength(1);
    expect(await listBoards(deps, 'someone-else')).toEqual([]);
    await removeBoard(deps, OWNER, board.id);
    await expect(removeBoard(deps, OWNER, board.id)).rejects.toMatchObject({ code: 'not_found' });
  });
});

describe('collecting listings (RR-10)', () => {
  it('needs a target', async () => {
    const { deps } = setup();
    await expect(collectListings(deps, OWNER)).rejects.toMatchObject({ code: 'target_missing' });
  });

  it('collects from every source, keeps what fits the target, and stores source, link and fetch date', async () => {
    const { deps, targets } = setup();
    await targets.save(OWNER, TARGET);
    for (const url of ['boards.greenhouse.io/globex', 'jobs.lever.co/initech', 'jobs.ashbyhq.com/hooli']) await addBoard(deps, OWNER, url);
    const report = await collectListings(deps, OWNER);

    expect(report.titles).toEqual(['Data Analyst', 'Business Intelligence Analyst']);
    expect(report.sources.map((s) => [s.source, s.label, s.fetched, s.matched, s.added, s.duplicates, s.error])).toEqual([
      ['greenhouse', 'Globex', 5, 1, 1, 0, ''],
      ['ashby', 'Hooli', 2, 1, 1, 0, ''],
      ['lever', 'Initech', 3, 1, 1, 0, ''],
      ['himalayas', 'Himalayas', 4, 2, 1, 1, ''],
    ]);
    expect(report).toMatchObject({ added: 4, reachedLimit: false, ranAt: NOW.toISOString() });

    const stored = await deps.listings.list(OWNER);
    expect(stored.map((l) => [l.source, l.company, l.title]).sort()).toEqual([
      ['ashby', 'Hooli', 'Junior Data Analyst'],
      ['greenhouse', 'Globex', 'Data Analyst'],
      ['himalayas', 'Wonka', 'Remote Data Analyst'],
      ['lever', 'Initech', 'Business Intelligence Analyst, New Grad'],
    ]);
    const globex = stored.find((l) => l.company === 'Globex')!;
    expect(globex).toMatchObject({ origin: 'collected', link: 'https://boards.greenhouse.io/globex/jobs/1', addedAt: NOW.toISOString(), postedOn: '2026-12-01', arrangement: 'hybrid', level: 'entry' });
    expect((await listBoards(deps, OWNER)).every((b) => b.lastFetchedAt === NOW.toISOString())).toBe(true);
  });

  it('adds nothing the second time', async () => {
    const { deps, targets } = setup();
    await targets.save(OWNER, TARGET);
    await addBoard(deps, OWNER, 'boards.greenhouse.io/globex');
    await collectListings(deps, OWNER);
    const again = await collectListings(deps, OWNER);
    expect(again.added).toBe(0);
    expect(again.sources.map((s) => [s.matched, s.duplicates])).toEqual([[1, 1], [2, 2]]);
  });

  it('does not ask a remote-only source when the target is not remote, and leaves a listing the user already added', async () => {
    const { deps, targets, http } = setup();
    await targets.save(OWNER, { ...TARGET, arrangements: ['hybrid', 'on_site'] });
    await addBoard(deps, OWNER, 'boards.greenhouse.io/globex');
    await addListing(deps, OWNER, { title: 'Data Analyst', company: 'Globex Inc', link: '', location: '', arrangement: null, text: 'Pasted earlier.', origin: 'pasted', sourceFileName: '' });
    const report = await collectListings(deps, OWNER);
    expect(report.sources).toHaveLength(1);
    expect(report.sources[0]).toMatchObject({ matched: 1, added: 0, duplicates: 1 });
    expect(http.requests.some((u) => u.includes('himalayas'))).toBe(false);
  });

  it('reports a source that fails and carries on with the rest', async () => {
    const { deps, targets } = setup({ [boardUrl('lever', 'initech')]: LEVER });
    await targets.save(OWNER, TARGET);
    await addBoard(deps, OWNER, 'jobs.lever.co/initech');
    await addBoard(deps, OWNER, 'boards.greenhouse.io/globex');
    deps.http.getJson = async (url) => {
      if (url.includes('greenhouse')) throw new Error('The source did not answer in time.');
      if (url.includes('lever')) return LEVER;
      return { jobs: [] };
    };
    const report = await collectListings(deps, OWNER);
    expect(report.sources.map((s) => [s.label, s.added, s.error])).toEqual([['Globex', 0, 'The source did not answer in time.'], ['Initech', 1, ''], ['Himalayas', 0, '']]);
  });
});

describe('the starter list of employers', () => {
  it('is well formed: every readable entry has a board name the app accepts, and no company appears twice', async () => {
    const { STARTER_LIST } = await import('./starterCompanies.ts');
    const { boardPage } = await import('./sources.ts');
    expect(STARTER_LIST.readable.length).toBeGreaterThanOrEqual(10);
    for (const entry of STARTER_LIST.readable) expect(parseBoardUrl(boardPage(entry.source, entry.token)), entry.company).toEqual({ source: entry.source, token: entry.token });
    const names = [...STARTER_LIST.readable, ...STARTER_LIST.pasteOnly].map((c) => c.company);
    expect(new Set(names).size).toBe(names.length);
    for (const c of STARTER_LIST.pasteOnly) expect(c.careersUrl === '' || /^https:\/\/\S+$/.test(c.careersUrl), c.company).toBe(true);
  });

  it('adds every readable company in one step, without fetching, and only once', async () => {
    const { addStarterCompanies, getStarterList } = await import('./collect.ts');
    const { deps, http } = setup();
    await addBoard(deps, OWNER, 'boards.greenhouse.io/globex');
    const before = await getStarterList(deps, OWNER);
    expect(before.readable.every((c) => !c.added)).toBe(true);
    const requests = http.requests.length;
    const result = await addStarterCompanies(deps, OWNER);
    expect(result.added).toBe(before.readable.length);
    expect(result.boards).toHaveLength(before.readable.length + 1);
    expect(http.requests.length).toBe(requests);
    expect((await getStarterList(deps, OWNER)).readable.every((c) => c.added)).toBe(true);
    expect((await addStarterCompanies(deps, OWNER)).added).toBe(0);
    expect(await listBoards(deps, 'someone-else')).toEqual([]);
  });
});
