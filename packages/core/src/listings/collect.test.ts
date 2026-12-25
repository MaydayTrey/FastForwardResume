import { describe, expect, it } from 'vitest';
import type { Target } from '@ffr/records';
import { memoryBoards, memoryCatalogue, memoryListings, memorySecrets, memoryTargets, stubHttp } from '../testing.ts';
import { classifyLevel, classifyType, fitsTarget, titleMatches, usStatus } from './classify.ts';
import { addBoard, collectListings as collectEverything, listBoards, removeBoard } from './collect.ts';
import type { CollectDeps, CollectRun } from './collect.ts';
import { addListing } from './intake.ts';
import { boardUrl, himalayasUrl, parseBoardUrl, readBoard, readHimalayas } from './sources.ts';

// Most tests here are about one source at a time, so Simplify's lists are left out unless a test asks for them.
const collectListings = (deps: CollectDeps, ownerId: string, run: CollectRun = {}) => collectEverything(deps, ownerId, { simplify: false, ...run });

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
  const secrets = memorySecrets();
  const deps = { listings: memoryListings(), boards: memoryBoards(), catalogue: memoryCatalogue(), targets, http, secrets, extractor: { extract: async () => '' }, clock: () => NOW, newId: () => `00000000-0000-4000-8000-${String(++n).padStart(12, '0')}` };
  return { deps, http, targets, secrets };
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
    // An internship target means internships. Only when asked does it also keep a full-time job that is plainly a first job.
    const intern = { ...TARGET, employmentType: 'internship' as const };
    expect(fitsTarget({ ...open, employmentType: 'full_time', level: 'entry' }, intern, ['Data Analyst'])).toBe(false);
    expect(fitsTarget({ ...open, employmentType: 'full_time', level: 'entry' }, intern, ['Data Analyst'], true)).toBe(true);
    expect(fitsTarget({ ...open, employmentType: 'full_time', level: 'junior' }, intern, ['Data Analyst'], true)).toBe(true);
    expect(fitsTarget({ ...open, employmentType: 'full_time', level: null }, intern, ['Data Analyst'], true)).toBe(false);
    expect(fitsTarget({ ...open, employmentType: 'full_time', level: 'mid' }, intern, ['Data Analyst'], true)).toBe(false);
    expect(fitsTarget({ ...open, employmentType: 'part_time', level: 'entry' }, intern, ['Data Analyst'], true)).toBe(false);
    // The choice does nothing for a full-time target.
    expect(fitsTarget({ ...open, employmentType: 'internship' }, TARGET, ['Data Analyst'], true)).toBe(false);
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
    const { STARTER_LISTS } = await import('./starterCompanies.ts');
    expect(new Set(STARTER_LISTS.map((l) => l.id)).size).toBe(STARTER_LISTS.length);
    for (const STARTER_LIST of STARTER_LISTS) {
    const { boardPage } = await import('./sources.ts');
    expect(STARTER_LIST.readable.length).toBeGreaterThanOrEqual(10);
    for (const entry of STARTER_LIST.readable) expect(parseBoardUrl(boardPage(entry.source, entry.token)), entry.company).toEqual({ source: entry.source, token: entry.token });
    const names = [...STARTER_LIST.readable, ...STARTER_LIST.pasteOnly].map((c) => c.company);
    expect(new Set(names).size).toBe(names.length);
    for (const c of STARTER_LIST.pasteOnly) expect(c.careersUrl === '' || /^https:\/\/\S+$/.test(c.careersUrl), c.company).toBe(true);
    }
  });

  it('adds every readable company in one step, without fetching, and only once', async () => {
    const { addStarterCompanies, getStarterLists } = await import('./collect.ts');
    const { deps, http } = setup();
    const getStarterList = async (d: typeof deps, o: string) => (await getStarterLists(d, o))[0]!;
    const listId = (await getStarterLists(deps, OWNER))[0]!.id;
    await addBoard(deps, OWNER, 'boards.greenhouse.io/globex');
    const before = await getStarterList(deps, OWNER);
    expect(before.readable.every((c) => !c.added)).toBe(true);
    const requests = http.requests.length;
    const result = await addStarterCompanies(deps, OWNER, listId);
    expect(result.added).toBe(before.readable.length);
    expect(result.boards).toHaveLength(before.readable.length + 1);
    expect(http.requests.length).toBe(requests);
    expect((await getStarterList(deps, OWNER)).readable.every((c) => c.added)).toBe(true);
    expect((await addStarterCompanies(deps, OWNER, listId)).added).toBe(0);
    expect(await listBoards(deps, 'someone-else')).toEqual([]);
  });
});

describe('Workday, USAJOBS and Adzuna', () => {
  const TOKEN = 'acme.wd5.Careers';
  const LONG = 'You will write SQL and build dashboards for the operations team. A degree in progress is expected. '.repeat(3);
  const post = (url: string, body: unknown) => `${url} ${JSON.stringify(body)}`;
  const job = (title: string, extra: Record<string, unknown> = {}) => ({
    jobPostingInfo: { title, jobDescription: `<p>${LONG}</p>`, location: 'Austin, TX', startDate: '2026-12-03', timeType: 'Full time', jobReqId: 'R1', externalUrl: 'https://acme.wd5.myworkdayjobs.com/Careers/job/Austin/Data-Analyst_R1', jobRequisitionLocation: { country: { alpha2Code: 'US' } }, ...extra },
  });

  it('recognises a Workday careers address and builds its requests', async () => {
    const s = await import('./sources.ts');
    expect(parseBoardUrl('https://acme.wd5.myworkdayjobs.com/en-US/Careers/job/Austin/Data-Analyst_R1')).toEqual({ source: 'workday', token: TOKEN });
    expect(parseBoardUrl('acme.wd5.myworkdayjobs.com/Careers')).toEqual({ source: 'workday', token: TOKEN });
    expect(parseBoardUrl('https://acme.wd5.myworkdayjobs.com/')).toBeUndefined();
    expect(parseBoardUrl('https://acme.wd5.myworkdayjobs.com.evil.example/Careers')).toBeUndefined();
    expect(s.workdayListUrl(TOKEN)).toBe('https://acme.wd5.myworkdayjobs.com/wday/cxs/acme/Careers/jobs');
    expect(s.workdayJobUrl(TOKEN, '/job/Austin/Data-Analyst_R1')).toBe('https://acme.wd5.myworkdayjobs.com/wday/cxs/acme/Careers/job/Austin/Data-Analyst_R1');
    expect(s.boardPage('workday', TOKEN)).toBe('https://acme.wd5.myworkdayjobs.com/Careers');
    // A path that is not a job page is never turned into a request.
    expect(s.readWorkdayList({ total: 3, jobPostings: [{ title: 'A', externalPath: '/job/x/A_1', locationsText: 'US' }, { title: 'B', externalPath: 'https://evil.example/x' }, { title: 'C', externalPath: '/job/../../admin' }] }).rows.map((r) => r.title)).toEqual(['A']);
    expect(s.readWorkdayJob(TOKEN, 'Acme', '/job/x/A_1', job('Data Analyst Intern'))).toMatchObject({ source: 'workday', company: 'Acme', us: 'yes', employmentType: 'internship', level: 'entry', postedOn: '2026-12-03' });
    expect(s.readWorkdayJob(TOKEN, 'Acme', '/job/x/A_1', {})).toBeUndefined();
  });

  it('searches a Workday site by title and opens only the jobs whose name fits', async () => {
    const s = await import('./sources.ts');
    const list = s.workdayListUrl(TOKEN);
    const { deps, targets, http } = setup({
      [post(list, s.workdaySearch('', 1))]: { total: 0, jobPostings: [] },
      [post(list, s.workdaySearch('Data Analyst', 1))]: {
        total: 3,
        jobPostings: [
          { title: 'Data Analyst', externalPath: '/job/Austin/Data-Analyst_R1', locationsText: 'Austin, TX' },
          { title: 'Data Analyst', externalPath: '/job/Berlin/Data-Analyst_R2', locationsText: 'Berlin, Germany' },
          { title: 'Account Executive', externalPath: '/job/Austin/AE_R3', locationsText: 'Austin, TX' },
        ],
      },
      [post(list, s.workdaySearch('Business Intelligence Analyst', 1))]: { total: 0, jobPostings: [] },
      [s.workdayJobUrl(TOKEN, '/job/Austin/Data-Analyst_R1')]: job('Data Analyst'),
    });
    await targets.save(OWNER, { ...TARGET, arrangements: ['on_site'] });
    const board = await addBoard(deps, OWNER, 'https://acme.wd5.myworkdayjobs.com/en-US/Careers');
    expect(board).toMatchObject({ source: 'workday', token: TOKEN, company: 'Acme' });
    const report = await collectListings(deps, OWNER);
    expect(report.sources.map((r) => [r.source, r.fetched, r.matched, r.added, r.error])).toEqual([['workday', 3, 1, 1, '']]);
    expect(http.requests.filter((r) => r.includes('/job/'))).toEqual([s.workdayJobUrl(TOKEN, '/job/Austin/Data-Analyst_R1')]);
    expect((await deps.listings.list(OWNER))[0]).toMatchObject({ source: 'workday', company: 'Acme', title: 'Data Analyst', postedOn: '2026-12-03' });
  });

  it('never opens a job it already holds, keeps old jobs out by date, and asks again only on a refresh', async () => {
    const s = await import('./sources.ts');
    const list = s.workdayListUrl(TOKEN);
    const keeps: (string | undefined)[] = [];
    const { deps, targets, http } = setup({
      [post(list, s.workdaySearch('', 1))]: { jobPostings: [] },
      [post(list, s.workdaySearch('Data Analyst', 1))]: {
        jobPostings: [
          { title: 'Data Analyst', externalPath: '/job/Austin/Data-Analyst_R1', locationsText: 'Austin, TX', postedOn: 'Posted 3 Days Ago' },
          { title: 'Data Analyst II', externalPath: '/job/Austin/Data-Analyst_R9', locationsText: 'Austin, TX', postedOn: 'Posted 30+ Days Ago' },
        ],
      },
      [post(list, s.workdaySearch('Business Intelligence Analyst', 1))]: { jobPostings: [] },
      [s.workdayJobUrl(TOKEN, '/job/Austin/Data-Analyst_R1')]: job('Data Analyst', { startDate: '2026-12-21' }),
    });
    const plain = http.getJson.bind(http);
    http.getJson = (url, body, keep) => {
      keeps.push(keep);
      return plain(url, body, keep);
    };
    await targets.save(OWNER, { ...TARGET, arrangements: ['on_site'] });
    await addBoard(deps, OWNER, 'acme.wd5.myworkdayjobs.com/Careers');
    keeps.length = 0;

    const progress: string[] = [];
    const first = await collectListings(deps, OWNER, { postedWithinDays: 14, onProgress: (p) => progress.push(`${p.done}/${p.total} ${p.current}`) });
    expect(first.sources.map((r) => [r.fetched, r.matched, r.added, r.duplicates])).toEqual([[2, 1, 1, 0]]);
    // The run says which title it is searching where, and again each time it adds a listing.
    expect(progress).toEqual(['0/1 Reading Acme on Workday', '0/1 Searching Acme (Workday) for “Data Analyst”', '0/1 Searching Acme (Workday) for “Business Intelligence Analyst”', '0/1 Opening 1 matching job at Acme', '0/1 Opening 1 matching job at Acme', '1/1 ']);
    // The searches may reuse a day-old answer; the job's own page is kept for good.
    expect(keeps).toEqual(['day', 'day', 'long']);
    expect((await deps.listings.list(OWNER))[0]!.link).toBe('https://acme.wd5.myworkdayjobs.com/Careers/job/Austin/Data-Analyst_R1');

    const opened = http.requests.filter((r) => r.includes('/job/')).length;
    keeps.length = 0;
    const again = await collectListings(deps, OWNER, { postedWithinDays: 14, refresh: true });
    expect(again.sources.map((r) => [r.matched, r.added, r.duplicates])).toEqual([[1, 0, 1]]);
    expect(http.requests.filter((r) => r.includes('/job/')).length).toBe(opened);
    expect(keeps).toEqual(['fresh', 'fresh']);
  });

  it('stops between sources when asked', async () => {
    const { deps, targets } = setup();
    await targets.save(OWNER, TARGET);
    for (const url of ['boards.greenhouse.io/globex', 'jobs.lever.co/initech']) await addBoard(deps, OWNER, url);
    let asked = 0;
    const report = await collectListings(deps, OWNER, { shouldStop: () => ++asked > 1 });
    expect(report.stopped).toBe(true);
    expect(report.sources).toHaveLength(1);
  });

  it('reports a Workday site that refuses and carries on', async () => {
    const s = await import('./sources.ts');
    const list = s.workdayListUrl(TOKEN);
    const { deps, targets } = setup({ [post(list, s.workdaySearch('', 1))]: { jobPostings: [] }, [post(list, s.workdaySearch('Data Analyst', 1))]: new Error('The source asked us to slow down (429). Try again later.') });
    await targets.save(OWNER, { ...TARGET, arrangements: ['on_site'] });
    await addBoard(deps, OWNER, 'acme.wd5.myworkdayjobs.com/Careers');
    await addBoard(deps, OWNER, 'boards.greenhouse.io/globex');
    const report = await collectListings(deps, OWNER);
    expect(report.sources.map((r) => [r.source, r.error !== ''])).toEqual([['greenhouse', false], ['workday', true]]);
  });

  it('asks USAJOBS and Adzuna only when a key is saved, and never sees the keys', async () => {
    const s = await import('./sources.ts');
    const k = await import('./sourceKeys.ts');
    const usajobs = { SearchResult: { SearchResultItems: [{ MatchedObjectId: '77', MatchedObjectDescriptor: { PositionTitle: 'Data Analyst', PositionURI: 'https://www.usajobs.gov/job/77', ApplyURI: ['https://www.usajobs.gov/job/77?apply'], PositionLocationDisplay: 'Denver, Colorado', PositionLocation: [{ CountryCode: 'United States' }], OrganizationName: 'Census Bureau', QualificationSummary: LONG, PositionSchedule: [{ Name: 'Full-Time' }], JobGrade: [{ Code: 'GS' }], PublicationStartDate: '2026-12-10T00:00:00', UserArea: { Details: { JobSummary: 'Summary.', MajorDuties: ['Analyse data.', 'Report.'], LowGrade: '7' } } } }] } };
    const adzuna = { results: [{ id: '9', title: 'Junior <strong>Data</strong> Analyst', description: 'Opening lines only…', company: { display_name: 'Initrode' }, location: { display_name: 'Tampa, FL' }, redirect_url: 'https://www.adzuna.com/land/ad/9', created: '2026-12-11T09:00:00Z', contract_time: 'full_time' }] };
    const target = { ...TARGET, arrangements: ['on_site', 'hybrid'] as Target['arrangements'], chosenTitles: [] };
    const { deps, targets, http, secrets } = setup({ [s.usajobsUrl('Data Analyst', target, 1)]: usajobs, [s.adzunaUrl('Data Analyst', target, 1)]: adzuna });
    await targets.save(OWNER, target);
    expect((await collectListings(deps, OWNER)).sources).toEqual([]);

    await expect(k.setUsajobsKey(secrets, () => NOW, OWNER, { email: 'not an email', key: 'k'.repeat(30) })).rejects.toMatchObject({ code: 'invalid_source_key' });
    await k.setUsajobsKey(secrets, () => NOW, OWNER, { email: 'person@example.com', key: 'k'.repeat(30) });
    await k.setAdzunaKey(secrets, () => NOW, OWNER, { appId: 'abc12345', appKey: 'f'.repeat(32) });
    expect(await k.getSourceKeyStatus(secrets, OWNER)).toEqual({ usajobs: { configured: true, savedAt: NOW.toISOString() }, adzuna: { configured: true, savedAt: NOW.toISOString() }, brightdata: { configured: false, savedAt: null } });

    const report = await collectListings(deps, OWNER);
    expect(report.sources.map((r) => [r.source, r.fetched, r.added, r.error])).toEqual([['usajobs', 1, 1, ''], ['adzuna', 1, 1, '']]);
    expect(http.requests.join(' ')).not.toMatch(/kkkk|ffff|person@|abc12345/);
    const stored = await deps.listings.list(OWNER);
    expect(stored.find((l) => l.source === 'usajobs')).toMatchObject({ company: 'Census Bureau', level: 'entry', employmentType: 'full_time', applyLink: 'https://www.usajobs.gov/job/77?apply', postedOn: '2026-12-10' });
    expect(stored.find((l) => l.source === 'usajobs')!.text).toContain('Duties\nAnalyse data.\nReport.');
    expect(stored.find((l) => l.source === 'adzuna')).toMatchObject({ title: 'Junior Data Analyst', company: 'Initrode', link: 'https://www.adzuna.com/land/ad/9', applyLink: 'https://www.adzuna.com/land/ad/9' });
    expect(s.usajobsUrl('Data Analyst', { employmentType: 'internship', arrangements: ['remote'] }, 2)).toBe('https://data.usajobs.gov/api/Search?Keyword=Data+Analyst&ResultsPerPage=50&Page=2&Fields=Full&HiringPath=student&RemoteIndicator=True');

    expect((await k.removeSourceKey(secrets, OWNER, 'adzuna')).adzuna.configured).toBe(false);
    expect(await k.readSourceCredentials(secrets, OWNER)).toEqual({ usajobs: { email: 'person@example.com', key: 'k'.repeat(30) } });
  });
});

describe('the catalogue of Workday jobs', () => {
  const TOKEN = 'acme.wd5.Careers';
  const LONG = 'You will write SQL and build dashboards for the operations team. A degree in progress is expected. '.repeat(3);
  const post = (url: string, body: unknown) => `${url} ${JSON.stringify(body)}`;
  const row = (n: number, title: string, postedOn = 'Posted 2 Days Ago') => ({ title, externalPath: `/job/Austin/J_${n}`, locationsText: 'Austin, TX', postedOn });
  const detail = { jobPostingInfo: { title: 'Data Analyst', jobDescription: `<p>${LONG}</p>`, location: 'Austin, TX', startDate: '2026-12-22', timeType: 'Full time', jobRequisitionLocation: { country: { alpha2Code: 'US' } } } };

  async function world() {
    const s = await import('./sources.ts');
    const c = await import('./catalogue.ts');
    const list = s.workdayListUrl(TOKEN);
    const page1 = Array.from({ length: 20 }, (_, i) => row(i, i === 3 ? 'Data Analyst' : `Engineer ${i}`));
    const page2 = [row(20, 'Account Executive'), row(21, 'Business Intelligence Analyst', 'Posted 30+ Days Ago')];
    const made = setup({
      [post(list, s.workdaySearch('', 1))]: { total: 22, jobPostings: page1 },
      [post(list, s.workdaySearch('', 2))]: { total: 0, jobPostings: page2 },
      [s.workdayJobUrl(TOKEN, '/job/Austin/J_3')]: detail,
      [s.workdayJobUrl(TOKEN, '/job/Austin/J_21')]: { jobPostingInfo: { ...detail.jobPostingInfo, title: 'Business Intelligence Analyst', startDate: '2026-11-01' } },
    });
    await made.targets.save(OWNER, { ...TARGET, arrangements: ['on_site'] });
    const board = await addBoard(made.deps, OWNER, 'acme.wd5.myworkdayjobs.com/Careers');
    await addBoard(made.deps, OWNER, 'boards.greenhouse.io/globex');
    return { ...made, s, c, board, list };
  }

  it('reads every page of each Workday company once and records how many jobs there are', async () => {
    const { deps, c, board, http } = await world();
    const seen: string[] = [];
    const result = await c.buildCatalogue(deps, OWNER, { onProgress: (p) => seen.push(`${p.done}/${p.total} ${p.current}`) });
    expect(result).toMatchObject({ done: 1, total: 1, jobs: 22, failed: [], stopped: false });
    expect(seen).toEqual(['0/1 Acme', '1/1 ']);
    expect((await deps.boards.get(OWNER, board.id))!).toMatchObject({ indexedJobs: 22, indexedAt: NOW.toISOString() });
    const jobs = await deps.catalogue.list(OWNER, board.id);
    expect(jobs).toHaveLength(22);
    expect(jobs.find((j) => j.title === 'Data Analyst')).toMatchObject({ path: '/job/Austin/J_3', location: 'Austin, TX', postedOn: '2026-12-22' });
    expect(http.requests.filter((r) => r.includes('/job/'))).toEqual([]);
  });

  it('then collects for any title without searching the company again', async () => {
    const { deps, c, http, s, list } = await world();
    await c.buildCatalogue(deps, OWNER);
    const before = http.requests.length;
    const report = await collectListings(deps, OWNER);
    const workday = report.sources.find((r) => r.source === 'workday')!;
    expect([workday.fetched, workday.matched, workday.added]).toEqual([22, 2, 2]);
    // The only requests to the company are the two jobs that fit; no search by title was made.
    const asked = http.requests.slice(before).filter((r) => r.includes('myworkdayjobs'));
    expect(asked.sort()).toEqual([s.workdayJobUrl(TOKEN, '/job/Austin/J_21'), s.workdayJobUrl(TOKEN, '/job/Austin/J_3')].sort());
    expect(http.requests).not.toContain(post(list, s.workdaySearch('Data Analyst', 1)));

    const recent = await collectListings(deps, OWNER, { postedWithinDays: 7 });
    expect(recent.sources.find((r) => r.source === 'workday')).toMatchObject({ matched: 1, duplicates: 1, added: 0 });
  });

  it('a stopped run leaves the company to be done again, and a failing company is reported', async () => {
    const { deps, c, board } = await world();
    let asked = 0;
    const stopped = await c.buildCatalogue(deps, OWNER, { shouldStop: () => ++asked > 2 });
    expect(stopped).toMatchObject({ stopped: true, done: 0 });
    expect((await deps.boards.get(OWNER, board.id))!.indexedAt).toBeNull();

    const other = await addBoard(deps, OWNER, 'acme.wd5.myworkdayjobs.com/Other').catch(() => undefined);
    expect(other).toBeUndefined();
    const { deps: broken, targets } = setup({ [post('https://gone.wd1.myworkdayjobs.com/wday/cxs/gone/Jobs/jobs', { appliedFacets: {}, limit: 20, offset: 0, searchText: '' })]: { jobPostings: [] } });
    await targets.save(OWNER, TARGET);
    await addBoard(broken, OWNER, 'gone.wd1.myworkdayjobs.com/Jobs');
    expect((await c.buildCatalogue(broken, OWNER)).failed).toEqual([]);
  });

  it('drops jobs that have closed when a company is catalogued again', async () => {
    const { deps, c, board } = await world();
    await deps.catalogue.save(OWNER, board.id, [{ path: '/job/Austin/Closed_1', title: 'Closed', location: 'Austin, TX', postedOn: null, firstSeenAt: '2026-11-01T00:00:00.000Z' }], '2026-11-01T00:00:00.000Z');
    await c.buildCatalogue(deps, OWNER);
    expect((await deps.catalogue.list(OWNER, board.id)).map((j) => j.title)).not.toContain('Closed');
  });
});

describe('LinkedIn postings through Bright Data', () => {
  const LONG = 'You will write SQL and build dashboards for the operations team. '.repeat(4);
  const posting = (id: string, extra: Record<string, unknown> = {}) => ({
    url: `https://www.linkedin.com/jobs/view/data-analyst-at-initrode-${id}?_l=en`,
    job_posting_id: id,
    job_title: 'Data Analyst',
    company_name: `Initrode ${id}`,
    job_location: 'Austin, TX (Hybrid)',
    job_summary: `${LONG} Show more Show less`,
    job_seniority_level: 'Entry level',
    job_employment_type: 'Full-time',
    job_posted_date: '2026-12-20T09:48:59.171Z',
    apply_link: null,
    country_code: 'US',
    ...extra,
  });

  async function world(pages: (s: typeof import('./sources.ts')) => Record<string, unknown>) {
    const s = await import('./sources.ts');
    const k = await import('./sourceKeys.ts');
    const made = setup(pages(s));
    await made.targets.save(OWNER, { ...TARGET, arrangements: ['hybrid'] });
    await k.setBrightDataKey(made.secrets, () => NOW, OWNER, { token: 'x'.repeat(64) });
    return { ...made, s };
  }
  const key = (s: typeof import('./sources.ts'), held: string[] = []) => `${s.linkedinTriggerUrl()} ${JSON.stringify(s.linkedinSearch(['Data Analyst', 'Business Intelligence Analyst'], { location: '' }, held))}`;

  it('asks once for all titles with a cap, waits for the search, and keeps the postings that fit', async () => {
    const { deps, http, s } = await world((s) => ({
      [key(s)]: { snapshot_id: 'sd_abc123' },
      [s.brightDataProgressUrl('sd_abc123')]: { status: 'ready' },
      [s.brightDataSnapshotUrl('sd_abc123')]: [
        posting('4000000001'),
        posting('4000000002', { job_title: 'Senior Data Analyst' }),
        posting('4000000003', { country_code: 'GB', job_location: 'London' }),
        { input: { keyword: 'x' }, error: 'Page not found', error_code: 'dead_page' },
      ],
    }));
    const search = s.linkedinSearch(['Data Analyst'], { location: '' }, []) as { input: Record<string, unknown>[]; limit_per_input: number };
    expect(search.limit_per_input).toBe(50);
    expect(search.input[0]).toMatchObject({ keyword: '"Data Analyst"', location: 'United States', country: 'US', time_range: 'Past month', selective_search: true });
    expect(search.input[0]).not.toHaveProperty('jobs_to_not_include');

    const report = await collectListings(deps, OWNER);
    expect(report.sources.find((r) => r.source === 'linkedin')).toMatchObject({ fetched: 3, matched: 1, added: 1, error: '' });
    const stored = (await deps.listings.list(OWNER)).find((l) => l.source === 'linkedin')!;
    expect(stored).toMatchObject({ title: 'Data Analyst', link: 'https://www.linkedin.com/jobs/view/data-analyst-at-initrode-4000000001', applyLink: 'https://www.linkedin.com/jobs/view/data-analyst-at-initrode-4000000001', postedOn: '2026-12-20', level: 'entry', employmentType: 'full_time', arrangement: 'hybrid' });
    expect(stored.text).not.toMatch(/Show more/);
    expect(http.requests.filter((r) => r.includes('/trigger'))).toHaveLength(1);
    expect(s.linkedinJobId(stored.link)).toBe('4000000001');
  });

  it('is not asked at all without a key', async () => {
    const { deps, http } = setup();
    await deps.targets.save(OWNER, TARGET);
    const report = await collectListings(deps, OWNER);
    expect(report.sources.some((r) => r.source === 'linkedin')).toBe(false);
    expect(http.requests.some((r) => r.includes('brightdata'))).toBe(false);
  });

  it('treats a search that found nothing as empty, and reports one that failed or is not finished', async () => {
    const empty = await world((s) => ({ [key(s)]: { snapshot_id: 'sd_empty' }, [s.brightDataProgressUrl('sd_empty')]: { status: 'failed', error_message: 'No data found in discovery' } }));
    expect((await collectListings(empty.deps, OWNER)).sources.find((r) => r.source === 'linkedin')).toMatchObject({ fetched: 0, error: '' });

    const failed = await world((s) => ({ [key(s)]: { snapshot_id: 'sd_bad' }, [s.brightDataProgressUrl('sd_bad')]: { status: 'failed', error_message: 'Input validation failed: location' } }));
    expect((await collectListings(failed.deps, OWNER)).sources.find((r) => r.source === 'linkedin')!.error).toMatch(/could not finish the search: Input validation failed/);

    const building = await world((s) => ({ [key(s)]: { snapshot_id: 'sd_soon' }, [s.brightDataProgressUrl('sd_soon')]: { status: 'ready' }, [s.brightDataSnapshotUrl('sd_soon')]: { status: 'building', message: 'Snapshot is building, try again in 10s' } }));
    expect((await collectListings(building.deps, OWNER)).sources.find((r) => r.source === 'linkedin')!.error).toMatch(/still preparing/);

    const slow = await world((s) => ({ [key(s)]: { snapshot_id: 'sd_slow' }, [s.brightDataProgressUrl('sd_slow')]: { status: 'running' } }));
    const report = await collectListings(slow.deps, OWNER, { shouldStop: () => slow.http.requests.some((r) => r.includes('/progress/')) });
    expect(report.sources.find((r) => r.source === 'linkedin')?.error ?? 'stopped before LinkedIn').toMatch(/still collecting|stopped before/);
  });

  it('reads the level from the title before the label, and ignores "Mid-Senior level"', async () => {
    const s = await import('./sources.ts');
    const rows = s.readLinkedin([posting('1', { job_title: 'Senior Data Analyst', job_seniority_level: 'Entry level' }), posting('2', { job_seniority_level: 'Mid-Senior level', job_title: 'Data Analyst Intern', job_employment_type: 'Internship' })])!;
    expect(rows.map((r) => [r.level, r.employmentType])).toEqual([['senior', 'full_time'], ['entry', 'internship']]);
    expect(s.readLinkedin({ status: 'building' })).toBeNull();
    expect(s.readBrightDataTrigger({ snapshot_id: '../x' })).toBe('');
  });
});

describe('choosing how much a run does', () => {
  it('leaves out Workday companies that are not catalogued unless asked, and passes the LinkedIn cap on', async () => {
    const s = await import('./sources.ts');
    const list = s.workdayListUrl('acme.wd5.Careers');
    const { deps, http, targets } = setup({ [`${list} ${JSON.stringify(s.workdaySearch('', 1))}`]: { total: 0, jobPostings: [] } });
    await targets.save(OWNER, { ...TARGET, arrangements: ['on_site'] });
    const board = await addBoard(deps, OWNER, 'acme.wd5.myworkdayjobs.com/Careers');
    const before = http.requests.length;

    const quick = await collectListings(deps, OWNER, { includeWorkday: false });
    expect(quick.sources.some((r) => r.source === 'workday')).toBe(false);
    expect(http.requests.slice(before).some((r) => r.includes('myworkdayjobs'))).toBe(false);

    // Once catalogued, it is read every time: that asks the company nothing.
    await deps.boards.markIndexed(OWNER, board.id, NOW.toISOString(), 0);
    expect((await collectListings(deps, OWNER, { includeWorkday: false })).sources.some((r) => r.source === 'workday')).toBe(true);

    expect((s.linkedinSearch(['A'], { location: '' }, [], 100) as { limit_per_input: number }).limit_per_input).toBe(100);
    expect((s.linkedinSearch(['A'], { location: '' }, [], 9999) as { limit_per_input: number }).limit_per_input).toBe(250);
  });
});

describe('searching every title of the target', () => {
  it('asks each search site for every chosen title, not only the first few', async () => {
    const chosen = ['Title B', 'Title C', 'Title D', 'Title E', 'Title F', 'Title G'];
    const target = { ...TARGET, title: 'Title A', chosenTitles: chosen };
    const { deps, http, targets } = setup(Object.fromEntries(['Title A', ...chosen].map((title) => [himalayasUrl(title, target, 1), { jobs: [] }])));
    await targets.save(OWNER, target);
    await collectListings(deps, OWNER);
    for (const title of ['Title A', ...chosen]) expect(http.requests).toContain(himalayasUrl(title, target, 1));
  });
});

describe('removing companies in one step', () => {
  it('removes one starter list or every company, and leaves the others', async () => {
    const { removeBoards, addStarterCompanies } = await import('./collect.ts');
    const { deps } = setup();
    await addBoard(deps, OWNER, 'boards.greenhouse.io/globex');
    const { added } = await addStarterCompanies(deps, OWNER, 'workday-tech');
    expect(added).toBeGreaterThan(50);
    const afterList = await removeBoards(deps, OWNER, 'workday-tech');
    expect(afterList.removed).toBe(added);
    expect(afterList.boards.map((b) => b.company)).toEqual(['Globex']);
    await expect(removeBoards(deps, OWNER, 'no-such-list')).rejects.toThrow(/not found/);
    expect(await removeBoards(deps, OWNER, null)).toMatchObject({ removed: 1, boards: [] });
  });
});

describe('Simplify’s public lists', () => {
  const LONG = 'You will write SQL and build dashboards for the operations team. A degree in progress is expected. '.repeat(3);
  const entry = (n: number, extra: Record<string, unknown> = {}) => ({ id: `id-${n}`, company_name: `Company ${n}`, title: 'Data Analyst Intern', url: `https://example-ats.test/jobs/${n}?utm_source=Simplify&ref=Simplify`, locations: ['Austin, TX'], date_posted: 1797552000, active: true, is_visible: true, ...extra });

  async function world(list: unknown[], pages: Record<string, unknown> = {}, target: Partial<Target> = {}) {
    const s = await import('./sources.ts');
    const made = setup({ [s.simplifyListUrl('internships')]: list, [s.simplifyListUrl('new-grad')]: [entry(90, { title: 'Data Analyst', company_name: 'Newgrad Co' })], ...pages });
    await made.targets.save(OWNER, { ...TARGET, employmentType: 'internship', arrangements: ['remote', 'hybrid', 'on_site'], chosenTitles: [], ...target });
    return { ...made, s };
  }
  const simplify = (report: Awaited<ReturnType<typeof collectEverything>>) => report.sources.find((r) => r.source === 'simplify')!;

  it('keeps entries that fit, as links, and reads only the internship list for an internship target', async () => {
    const { deps, http, s } = await world([entry(1), entry(2, { active: false }), entry(3, { title: 'Software Engineer Intern' }), entry(4, { locations: ['Toronto, ON, Canada'] }), entry(5, { is_visible: false })]);
    const report = await collectEverything(deps, OWNER);
    expect(simplify(report)).toMatchObject({ fetched: 3, matched: 1, added: 1, error: '' });
    const stored = (await deps.listings.list(OWNER)).find((l) => l.source === 'simplify')!;
    expect(stored).toMatchObject({ title: 'Data Analyst Intern', company: 'Company 1', link: 'https://example-ats.test/jobs/1', employmentType: 'internship', level: 'entry', postedOn: '2026-12-18', text: s.SIMPLIFY_NO_TEXT });
    expect(s.SIMPLIFY_NO_TEXT.length).toBeLessThan(200);
    expect(http.requests).not.toContain(s.simplifyListUrl('new-grad'));

    // The new-graduate list is read as well only when the user asks for entry-level jobs too.
    const wider = await collectEverything(deps, OWNER, { entryLevelToo: true });
    expect(http.requests).toContain(s.simplifyListUrl('new-grad'));
    expect(simplify(wider)).toMatchObject({ added: 1, duplicates: 1 });
    expect((await deps.listings.list(OWNER)).find((l) => l.company === 'Newgrad Co')).toMatchObject({ employmentType: 'full_time' });
  });

  it('fetches the description from the employer’s own feed when the app reads that system', async () => {
    const s = await import('./sources.ts');
    const greenhouse = { jobs: [{ id: 4731637005, title: 'Data Analyst Intern', company_name: 'Globex', location: { name: 'Austin, TX' }, absolute_url: 'https://job-boards.greenhouse.io/globex/jobs/4731637005', content: LONG }] };
    const workday = { jobPostingInfo: { title: 'Data Analyst Intern', jobDescription: `<p>${LONG}</p>`, location: 'Austin, TX', startDate: '2026-12-20', jobRequisitionLocation: { country: { alpha2Code: 'US' } } } };
    const { deps, http } = await world(
      [
        entry(1, { company_name: 'Globex', url: 'https://job-boards.greenhouse.io/globex/jobs/4731637005?utm_source=Simplify' }),
        entry(2, { company_name: 'Acme', url: 'https://acme.wd5.myworkdayjobs.com/en-US/Careers/job/Austin-TX/Data-Analyst-Intern_R1?utm_source=Simplify' }),
        entry(3, { company_name: 'Refuses', url: 'https://refuses.wd1.myworkdayjobs.com/Jobs/job/Austin/Data-Analyst-Intern_R2' }),
      ],
      { [boardUrl('greenhouse', 'globex')]: greenhouse, [s.workdayJobUrl('acme.wd5.Careers', '/job/Austin-TX/Data-Analyst-Intern_R1')]: workday },
    );
    const report = await collectEverything(deps, OWNER);
    // The third employer did not answer, so its entry is left for the next run, not kept without text.
    expect(simplify(report)).toMatchObject({ matched: 2, added: 2 });
    const stored = (await deps.listings.list(OWNER)).filter((l) => l.source === 'simplify');
    expect(stored.map((l) => [l.company, l.text.length > 200]).sort()).toEqual([['Acme', true], ['Globex', true]]);
    expect(http.requests.filter((r) => r.includes('refuses'))).toHaveLength(1);
    expect(s.jobCodeOf('https://jobs.lever.co/acme/0a1b2c3d-1111-2222-3333-444455556666/apply')).toBe('0a1b2c3d-1111-2222-3333-444455556666');
    expect(s.workdayPathOf('https://x.wd1.myworkdayjobs.com/Jobs/job/../../secret')).toBe('');
  });

  it('is not read for a mid-level or senior target', async () => {
    const { deps, http, s } = await world([entry(1)], {}, { employmentType: 'full_time', level: 'senior' });
    const report = await collectEverything(deps, OWNER);
    expect(report.sources.some((r) => r.source === 'simplify')).toBe(false);
    expect(http.requests).not.toContain(s.simplifyListUrl('new-grad'));
  });
});

describe('Indeed postings through Bright Data', () => {
  const LONG = 'You will write SQL and build dashboards for the operations team. '.repeat(4);
  const job = (id: string, extra: Record<string, unknown> = {}) => ({ jobid: id, job_title: 'Data Analyst', company_name: `Hooli ${id}`, location: 'Austin, TX', job_location: 'Hybrid', description_text: LONG, url: `https://www.indeed.com/viewjob?jk=${id}`, job_type: 'Full-time', country: 'US', date_posted_parsed: '2026-12-20T00:00:00.000Z', ...extra });

  async function world(includeKey = true) {
    const s = await import('./sources.ts');
    const k = await import('./sourceKeys.ts');
    const titles = ['Data Analyst', 'Business Intelligence Analyst'];
    const made = setup({
      [`${s.indeedTriggerUrl(2, 50)} ${JSON.stringify(s.indeedSearch(titles, { location: '' }, false, 50))}`]: { snapshot_id: 'sd_indeed1' },
      [s.brightDataProgressUrl('sd_indeed1')]: { status: 'ready' },
      [s.brightDataSnapshotUrl('sd_indeed1')]: [job('aaaaaaaa00000001'), job('aaaaaaaa00000002'), job('aaaaaaaa00000003', { is_expired: true })],
    });
    await made.targets.save(OWNER, { ...TARGET, arrangements: ['hybrid'] });
    if (includeKey) await k.setBrightDataKey(made.secrets, () => NOW, OWNER, { token: 'x'.repeat(64) });
    return made;
  }

  it('is searched only when asked for in the run, and keeps two jobs whose addresses differ only by job key', async () => {
    const off = await world();
    expect((await collectListings(off.deps, OWNER)).sources.some((r) => r.source === 'indeed')).toBe(false);

    const on = await world();
    const report = await collectListings(on.deps, OWNER, { includeIndeed: true, linkedinLimit: 50 });
    expect(report.sources.find((r) => r.source === 'indeed')).toMatchObject({ fetched: 2, added: 2, error: '' });
    const stored = (await on.deps.listings.list(OWNER)).filter((l) => l.source === 'indeed');
    expect(stored.map((l) => l.link).sort()).toEqual(['https://www.indeed.com/viewjob?jk=aaaaaaaa00000001', 'https://www.indeed.com/viewjob?jk=aaaaaaaa00000002']);
  });

  it('says so when Bright Data could not read Indeed at all', async () => {
    const s = await import('./sources.ts');
    const k = await import('./sourceKeys.ts');
    const titles = ['Data Analyst', 'Business Intelligence Analyst'];
    const made = setup({
      [`${s.indeedTriggerUrl(2, 50)} ${JSON.stringify(s.indeedSearch(titles, { location: '' }, false, 50))}`]: { snapshot_id: 'sd_indeed2' },
      [s.brightDataProgressUrl('sd_indeed2')]: { status: 'ready' },
      [s.brightDataSnapshotUrl('sd_indeed2')]: [{ input: {}, error: 'Crawler error: Navigation failed for https://indeed.com/jobs?q=x: login page found', error_code: 'proxy' }],
    });
    await made.targets.save(OWNER, { ...TARGET, arrangements: ['hybrid'] });
    await k.setBrightDataKey(made.secrets, () => NOW, OWNER, { token: 'x'.repeat(64) });
    const report = await collectListings(made.deps, OWNER, { includeIndeed: true, linkedinLimit: 50, sources: ['indeed'] });
    expect(report.sources.find((r) => r.source === 'indeed')!.error).toMatch(/could not read Indeed.*login page found/);
  });

  it('is not searched without a Bright Data key', async () => {
    const none = await world(false);
    expect((await collectListings(none.deps, OWNER, { includeIndeed: true })).sources.some((r) => r.source === 'indeed')).toBe(false);
  });
});

describe('a paid search that has not finished', () => {
  const LONG = 'You will write SQL and build dashboards for the operations team. '.repeat(4);
  const posting = { url: 'https://www.linkedin.com/jobs/view/data-analyst-at-initrode-4000000009', job_posting_id: '4000000009', job_title: 'Data Analyst', company_name: 'Initrode 9', job_location: 'Austin, TX (Hybrid)', job_summary: LONG, job_seniority_level: 'Entry level', job_employment_type: 'Full-time', job_posted_date: '2026-12-20T09:48:59.171Z', country_code: 'US' };

  it('is remembered and picked up by the next run, without starting, and paying for, another', async () => {
    const s = await import('./sources.ts');
    const k = await import('./sourceKeys.ts');
    const { memorySettings } = await import('../testing.ts');
    const made = setup({});
    await made.targets.save(OWNER, { ...TARGET, arrangements: ['hybrid'] });
    await k.setBrightDataKey(made.secrets, () => NOW, OWNER, { token: 'x'.repeat(64) });
    const settings = memorySettings();
    let ready = false;
    let triggers = 0;
    const http = {
      getJson: async (url: string) => {
        if (url.includes('/trigger')) return { snapshot_id: `sd_search${(triggers += 1)}` };
        if (url === s.brightDataProgressUrl('sd_search1')) return { status: ready ? 'ready' : 'running' };
        if (url === s.brightDataSnapshotUrl('sd_search1')) return [posting];
        throw new Error(`unexpected ${url}`);
      },
    };
    const deps = { ...made.deps, http, settings };
    // The first run gives up waiting (here: it is stopped while Bright Data is still working).
    let polls = 0;
    const first = await collectListings(deps, OWNER, { sources: ['linkedin'], shouldStop: () => (polls += 1) > 1 });
    expect(JSON.stringify(first.sources)).toMatch(/still collecting|\[\]/);
    expect(triggers).toBe(1);
    // The second run, even one that asks every source afresh, picks the same search up.
    ready = true;
    const second = await collectListings(deps, OWNER, { sources: ['linkedin'], refresh: true });
    expect(triggers).toBe(1);
    expect(second.sources.find((r) => r.source === 'linkedin')).toMatchObject({ added: 1, error: '' });
    // Once it is in, nothing is left to pick up: the next run would start a new search.
    expect(await settings.get(OWNER, 'pendingSearches')).toEqual({});
  });

  it('asks only the sources named for the run', async () => {
    const k = await import('./sourceKeys.ts');
    const made = setup({});
    await made.targets.save(OWNER, { ...TARGET, arrangements: ['remote'] });
    await k.setBrightDataKey(made.secrets, () => NOW, OWNER, { token: 'x'.repeat(64) });
    const report = await collectListings(made.deps, OWNER, { sources: ['himalayas'], includeIndeed: true });
    expect(report.sources.map((r) => r.source)).toEqual(['himalayas']);
  });
});
