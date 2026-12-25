// Sprint 4 through the real API and the real database. The job feeds and the
// model are stubbed: no test touches the network.
import { mkdtempSync, rmSync } from 'node:fs';
import { createServer } from 'node:http';
import type { Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createClient } from '@ffr/contract';
import type { Client } from '@ffr/contract';
import { boardUrl, ensureLocalOwner, ModelFailure } from '@ffr/core';
import type { ModelRequest } from '@ffr/core';
import {
  createApplicationRepository,
  createBoardRepository,
  createCatalogueRepository,
  createCompanyRepository,
  createListingRepository,
  createModelCallRepository,
  createOwnerRepository,
  createPositionRepository,
  createProfileRepository,
  createRequirementsRepository,
  createKitRepository,
  createResumeRepository,
  createResumeVersionRepository,
  createSettingsRepository,
  createTargetRepository,
  openDatabase,
} from '@ffr/storage';
import type { Database } from '@ffr/storage';
import { createApp } from './app.ts';
import { createFileSecretStore } from './fileSecretStore.ts';
import { createHandlers } from './handlers.ts';
import { createHttpJson } from './httpJson.ts';
import { createLocalFileStore } from './localFileStore.ts';
import { createTextExtractor } from './textExtractor.ts';

const BODY = 'You will write SQL, build Tableau dashboards and explain findings to the operations team. A degree in progress or completed is expected. '.repeat(3);
const FEEDS: Record<string, unknown> = {
  // Simplify's public lists, with one entry that does not fit the target.
  'https://raw.githubusercontent.com/SimplifyJobs/New-Grad-Positions/dev/.github/scripts/listings.json': [{ id: 's1', company_name: 'Vandelay', title: 'Hardware Engineer', url: 'https://example.com/jobs/1', locations: ['Austin, TX'], date_posted: 1797552000, active: true, is_visible: true }],
  'https://raw.githubusercontent.com/SimplifyJobs/Summer2027-Internships/dev/.github/scripts/listings.json': [],
  [boardUrl('greenhouse', 'globex')]: {
    jobs: [
      { id: 1, title: 'Data Analyst', company_name: 'Globex', location: { name: 'Austin, TX' }, absolute_url: 'https://boards.greenhouse.io/globex/jobs/1', first_published: '2026-12-01T10:00:00-05:00', content: `&lt;p&gt;${BODY}&lt;/p&gt;` },
      { id: 2, title: 'Senior Data Analyst', company_name: 'Globex', location: { name: 'Austin, TX' }, absolute_url: 'https://boards.greenhouse.io/globex/jobs/2', content: 'Lead.' },
      { id: 3, title: 'Data Analyst', company_name: 'Globex', location: { name: 'Berlin, Germany' }, absolute_url: 'https://boards.greenhouse.io/globex/jobs/3', content: 'Berlin.' },
    ],
  },
  [boardUrl('ashby', 'hooli')]: {
    jobs: [{ id: 'x', title: 'Junior Data Analyst', employmentType: 'FullTime', location: 'Remote', isRemote: true, address: { postalAddress: { addressCountry: 'United States' } }, publishedAt: '2026-12-10T00:00:00.000+00:00', jobUrl: 'https://jobs.ashbyhq.com/hooli/x', applyUrl: 'https://jobs.ashbyhq.com/hooli/x/application', descriptionPlain: `${BODY} Hooli.` }],
  },
};
const HIMALAYAS = { jobs: [{ title: 'Remote Data Analyst', companyName: 'Wonka', employmentType: 'Full Time', seniority: ['Entry-level'], locationRestrictions: ['United States'], description: `<p>${BODY} Wonka.</p>`, pubDate: 1796758252, applicationLink: 'https://himalayas.app/companies/wonka/jobs/remote-data-analyst' }] };

let server: Server;
let database: Database;
let api: Client;
let dir: string;
const fetched: string[] = [];
const modelRequests: ModelRequest[] = [];
let modelReply: unknown;

beforeAll(async () => {
  dir = mkdtempSync(join(tmpdir(), 'ffr-sprint4-'));
  database = await openDatabase();
  const clock = () => new Date();
  const owner = await ensureLocalOwner(createOwnerRepository(database.db), clock, () => crypto.randomUUID());
  const fakeFetch = (async (input: URL | string) => {
    const url = String(input);
    fetched.push(url);
    const body = FEEDS[url] ?? (url.startsWith('https://himalayas.app/') ? HIMALAYAS : undefined);
    return body === undefined ? new Response('missing', { status: 404 }) : new Response(JSON.stringify(body), { status: 200 });
  }) as typeof fetch;
  let port = 0;
  const app = createApp({
    handlers: createHandlers({
      settings: createSettingsRepository(database.db),
      secrets: createFileSecretStore(join(dir, 'secrets.json')),
      resumes: createResumeRepository(database.db),
      profiles: createProfileRepository(database.db),
      targets: createTargetRepository(database.db),
      versions: createResumeVersionRepository(database.db),
      companies: createCompanyRepository(database.db),
      positions: createPositionRepository(database.db),
      applications: createApplicationRepository(database.db),
      listings: createListingRepository(database.db),
      boards: createBoardRepository(database.db),
      catalogue: createCatalogueRepository(database.db),
      requirements: createRequirementsRepository(database.db),
      kits: createKitRepository(database.db),
      http: createHttpJson(join(dir, 'cache'), { fetch: fakeFetch, gapMs: 0, workdayGapMs: 0, workdayRetryMs: 0 }),
      modelCalls: createModelCallRepository(database.db),
      provider: {
        complete: async (request) => {
          modelRequests.push(request);
          if (modelReply instanceof ModelFailure) throw modelReply;
          return { output: modelReply, model: request.model, inputTokens: 900, outputTokens: 300 };
        },
      },
      extractor: createTextExtractor(),
      files: createLocalFileStore(join(dir, 'uploads')),
      clock,
      newId: () => crypto.randomUUID(),
      environmentKey: () => 'test-key-from-environment',
      model: 'claude-opus-5-6',
      appVersion: 'test',
      dataDirectory: dir,
    }),
    context: async () => ({ owner }),
    allowedHosts: () => [`127.0.0.1:${port}`],
  });
  server = createServer((req, res) => void app(req, res));
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  port = (server.address() as AddressInfo).port;
  api = createClient(`http://127.0.0.1:${port}`);
}, 60_000);

afterAll(async () => {
  await new Promise((resolve) => server.close(resolve));
  await database.close();
  rmSync(dir, { recursive: true, force: true });
});

describe('RR-10 collecting listings', () => {
  it('needs a target first', async () => {
    await expect(api.collectListings({})).rejects.toMatchObject({ code: 'target_missing', status: 422 });
  });

  it('adds companies by their careers-page address and refuses other sites', async () => {
    await api.saveTarget({ title: 'Data Analyst', level: 'entry', employmentType: 'full_time', arrangements: ['remote', 'hybrid', 'on_site'], location: '' });
    expect(await api.addBoard({ url: 'https://boards.greenhouse.io/globex/jobs/1' })).toMatchObject({ source: 'greenhouse', token: 'globex', company: 'Globex', lastFetchedAt: null });
    expect(await api.addBoard({ url: 'jobs.ashbyhq.com/hooli' })).toMatchObject({ source: 'ashby', company: 'Hooli' });
    await expect(api.addBoard({ url: 'https://www.linkedin.com/company/globex/jobs' })).rejects.toMatchObject({ code: 'invalid_board', status: 422 });
    await expect(api.addBoard({ url: 'https://jobs.lever.co/nobody-here' })).rejects.toMatchObject({ code: 'source_unavailable' });
    await expect(api.addBoard({ url: 'boards.greenhouse.io/globex' })).rejects.toMatchObject({ code: 'duplicate_board' });
    expect((await api.listBoards({})).boards.map((b) => b.company)).toEqual(['Globex', 'Hooli']);
  });

  it('collects matching listings from every source and stores source, link and fetch date', async () => {
    const before = Date.now();
    const report = await api.collectListings({});
    expect(report.titles).toEqual(['Data Analyst']);
    expect(report.sources.map((s) => [s.source, s.label, s.fetched, s.matched, s.added, s.error])).toEqual([
      ['greenhouse', 'Globex', 3, 1, 1, ''],
      ['ashby', 'Hooli', 1, 1, 1, ''],
      ['himalayas', 'Himalayas', 1, 1, 1, ''],
      ['simplify', 'Simplify’s public lists', 1, 0, 0, ''],
    ]);
    expect(report.added).toBe(3);

    const { listings } = await api.listListings({});
    expect(listings.map((l) => [l.source, l.company, l.title, l.origin]).sort()).toEqual([
      ['ashby', 'Hooli', 'Junior Data Analyst', 'collected'],
      ['greenhouse', 'Globex', 'Data Analyst', 'collected'],
      ['himalayas', 'Wonka', 'Remote Data Analyst', 'collected'],
    ]);
    const globex = listings.find((l) => l.company === 'Globex')!;
    expect(globex).toMatchObject({ link: 'https://boards.greenhouse.io/globex/jobs/1', postedOn: '2026-12-01', location: 'Austin, TX' });
    expect(Date.parse(globex.addedAt)).toBeGreaterThanOrEqual(before - 1000);
    expect(globex.text).toContain('You will write SQL');
    const wonka = listings.find((l) => l.company === 'Wonka')!;
    expect(wonka).toMatchObject({ arrangement: 'remote', level: 'entry', applyLink: wonka.link });
    expect((await api.listBoards({})).boards.every((b) => b.lastFetchedAt !== null)).toBe(true);
  });

  it('reads each board at most once a day and adds nothing new the second time', async () => {
    const requestsBefore = fetched.length;
    const again = await api.collectListings({});
    expect(again.added).toBe(0);
    expect(again.sources.every((s) => s.duplicates === s.matched)).toBe(true);
    expect(fetched.length).toBe(requestsBefore);
    // Each board was fetched once in all: adding a company and collecting shared one request.
    expect(fetched.filter((u) => u === boardUrl('greenhouse', 'globex'))).toHaveLength(1);
    expect(fetched.every((u) => /^https:\/\/(boards-api\.greenhouse\.io|api\.lever\.co|api\.ashbyhq\.com|himalayas\.app|raw\.githubusercontent\.com\/SimplifyJobs)\//.test(u))).toBe(true);
  });

  it('removes a company', async () => {
    const { boards } = await api.listBoards({});
    expect(await api.removeBoard({ boardId: boards[1]!.id })).toEqual({ deleted: true });
    expect((await api.listBoards({})).boards).toHaveLength(1);
  });
});

describe('RR-11 requirements', () => {
  it('estimates the cost before anything is sent', async () => {
    const status = await api.getExtractionStatus({});
    expect(status).toMatchObject({ listings: 3, extracted: 0, pending: 3, tooShort: 0, estimate: { model: 'claude-opus-5-6', outputTokens: 4500 } });
    expect(status.estimate.usd).toBeGreaterThan(0.09);
    expect(status.estimate.usd).toBeLessThan(0.2);
    expect(modelRequests).toHaveLength(0);
  });

  it('sends nothing until the privacy notice is confirmed', async () => {
    await expect(api.extractRequirements({ limit: 5, skip: [] })).rejects.toMatchObject({ code: 'notice_not_acknowledged' });
    expect(modelRequests).toHaveLength(0);
    const notice = await api.getPrivacyNotice({});
    expect(notice.version).toBe(15);
    await api.acknowledgePrivacyNotice({ version: notice.version });
  });

  it('reads each listing once into required and preferred requirements of every kind', async () => {
    modelReply = {
      requirements: [
        { kind: 'skill', name: 'SQL', importance: 'required', detail: 'You will write SQL' },
        { kind: 'skill', name: 'Tableau', importance: 'preferred', detail: 'build Tableau dashboards' },
        { kind: 'education', name: "Bachelor's degree", importance: 'required', detail: 'A degree in progress or completed' },
        { kind: 'experience', name: '1+ years experience', importance: 'preferred', detail: 'One year preferred' },
        { kind: 'certification', name: 'Tableau Desktop Specialist', importance: 'preferred', detail: 'A plus' },
        { kind: 'project', name: 'Portfolio', importance: 'preferred', detail: 'Share a dashboard you built' },
        { kind: 'knockout', name: 'US work authorization', importance: 'required', detail: 'No sponsorship' },
      ],
      minYearsExperience: 0,
    };
    expect(await api.extractRequirements({ limit: 2, skip: [] })).toEqual({ done: 2, failed: [], remaining: 1 });
    expect(await api.extractRequirements({ limit: 5, skip: [] })).toEqual({ done: 1, failed: [], remaining: 0 });
    expect(await api.extractRequirements({ limit: 5, skip: [] })).toEqual({ done: 0, failed: [], remaining: 0 });
    expect(modelRequests).toHaveLength(3);
    // Only the title and the listing text leave the machine.
    expect(modelRequests.every((r) => /^Job title: .+\n\n<listing>\n[\s\S]+\n<\/listing>$/.test(r.prompt))).toBe(true);
    expect(modelRequests.every((r) => r.apiKey === 'test-key-from-environment' && !r.prompt.includes('test-key'))).toBe(true);

    const { listings } = await api.listListings({});
    const { requirements } = await api.getListingRequirements({ listingId: listings[0]!.id });
    expect(requirements!.requirements.map((r) => r.kind)).toEqual(['skill', 'skill', 'education', 'experience', 'certification', 'project', 'knockout']);
    expect(requirements).toMatchObject({ listingId: listings[0]!.id, minYearsExperience: 0 });
    expect(await api.getExtractionStatus({})).toMatchObject({ extracted: 3, pending: 0, estimate: { usd: 0 } });
  });

  it('rejects model output that does not fit the schema', async () => {
    await api.addListing({ title: 'Reporting Analyst', company: 'Initech', link: '', location: '', arrangement: null, text: `${BODY} Initech.`, origin: 'pasted', sourceFileName: '' });
    modelReply = { requirements: [{ kind: 'vibes', name: 'Hustle', importance: 'required', detail: 'x' }], minYearsExperience: null };
    const batch = await api.extractRequirements({ limit: 5, skip: [] });
    expect(batch).toMatchObject({ done: 0, remaining: 0 });
    expect(batch.failed).toHaveLength(1);
    expect(batch.failed[0]).toMatchObject({ title: 'Reporting Analyst' });
    const { listings } = await api.listListings({});
    const initech = listings.find((l) => l.company === 'Initech')!;
    expect((await api.getListingRequirements({ listingId: initech.id })).requirements).toBeNull();

    modelReply = { requirements: [{ kind: 'skill', name: 'Excel', importance: 'required', detail: 'Excel' }, { kind: 'skill', name: 'sql', importance: 'preferred', detail: 'SQL a plus' }], minYearsExperience: 2 };
    expect(await api.extractRequirements({ limit: 5, skip: [] })).toMatchObject({ done: 1, failed: [] });
  });
});

describe('RR-12 patterns', () => {
  it('shows the share of listings asking for each requirement, required and preferred, with the sample size', async () => {
    const report = await api.getPatternReport({ title: '' });
    expect(report).toMatchObject({ title: '', sampleSize: 4, listings: 4 });
    const sql = report.patterns.find((p) => p.name === 'SQL')!;
    expect(sql).toEqual({ kind: 'skill', name: 'SQL', required: 3, preferred: 1, requiredShare: 0.75, preferredShare: 0.25 });
    expect(report.patterns[0]).toBe(sql);
    expect(report.patterns.find((p) => p.name === 'Tableau')).toMatchObject({ required: 0, preferred: 3, preferredShare: 0.75 });
    expect(report.patterns.find((p) => p.kind === 'knockout')).toMatchObject({ name: 'US work authorization', required: 3 });
    expect(report.experience).toEqual({ stated: 4, byYears: [{ years: 0, listings: 3 }, { years: 2, listings: 1 }] });
  });

  it('filters by title, and removing a listing removes it from the sample', async () => {
    expect(await api.getPatternReport({ title: 'reporting' })).toMatchObject({ sampleSize: 1, listings: 1, patterns: [{ name: 'Excel', requiredShare: 1 }, { name: 'sql', preferredShare: 1 }] });
    const { listings } = await api.listListings({});
    await api.deleteListing({ listingId: listings.find((l) => l.company === 'Initech')!.id });
    expect(await api.getPatternReport({ title: '' })).toMatchObject({ sampleSize: 3, listings: 3 });
    expect((await api.getPatternReport({ title: '' })).patterns.find((p) => p.name === 'Excel')).toBeUndefined();
  });
});

describe('starter list of employers', () => {
  it('adds every readable company in one request', async () => {
    const list = (await api.getStarterLists({})).lists[0]!;
    expect(list.readable.length).toBeGreaterThanOrEqual(10);
    expect(list.pasteOnly.length).toBeGreaterThan(30);
    const before = (await api.listBoards({})).boards.length;
    const result = await api.addStarterCompanies({ listId: list.id });
    expect(result.added).toBe(list.readable.length);
    expect(result.boards).toHaveLength(before + list.readable.length);
    expect((await api.getStarterLists({})).lists[0]!.readable.every((c) => c.added)).toBe(true);
    expect((await api.addStarterCompanies({ listId: list.id })).added).toBe(0);
  });
});

describe('keys for search sites', () => {
  it('saves and removes a key without ever returning it', async () => {
    expect(await api.getSourceKeys({})).toEqual({ usajobs: { configured: false, savedAt: null }, adzuna: { configured: false, savedAt: null }, brightdata: { configured: false, savedAt: null } });
    // A Bright Data key is saved and removed the same way, and is never returned.
    const bright = await api.setBrightDataKey({ token: 'b'.repeat(64) });
    expect(bright.brightdata.configured).toBe(true);
    expect(JSON.stringify(bright)).not.toContain('bbbbbbbb');
    await expect(api.setBrightDataKey({ token: 'short' })).rejects.toThrow(/does not look like/);
    expect((await api.removeSourceKey({ source: 'brightdata' })).brightdata.configured).toBe(false);
    await expect(api.setAdzunaKey({ appId: 'x', appKey: 'short' })).rejects.toThrow('Adzuna');
    const saved = await api.setAdzunaKey({ appId: 'abc12345', appKey: 'f'.repeat(32) });
    expect(saved.adzuna.configured).toBe(true);
    expect(JSON.stringify(saved)).not.toContain('ffff');
    expect((await api.removeSourceKey({ source: 'adzuna' })).adzuna.configured).toBe(false);
  });
});

describe('collecting in the background', () => {
  it('starts a run, reports progress and finishes with the report', async () => {
    expect((await api.getCollectionProgress({})).state === 'idle' || (await api.getCollectionProgress({})).state === 'done').toBe(true);
    const started = await api.startCollection({ postedWithinDays: 30 });
    expect(started.state).toBe('running');
    let progress = started;
    for (let i = 0; i < 200 && progress.state === 'running'; i += 1) {
      await new Promise((resolve) => setTimeout(resolve, 100));
      progress = await api.getCollectionProgress({});
    }
    expect(progress.state).toBe('done');
    expect(progress.report?.sources.length).toBe(progress.total);
    expect((await api.stopCollection({})).state).toBe('done');
  }, 60_000);
});

describe('cataloguing every Workday job', () => {
  it('reads a company once in the background and stores its jobs', async () => {
    (FEEDS as Record<string, unknown>)['https://initech.wd5.myworkdayjobs.com/wday/cxs/initech/Careers/jobs'] = {
      total: 2,
      jobPostings: [
        { title: 'Support Engineer', externalPath: '/job/Austin/Support-Engineer_R1', locationsText: 'Austin, TX', postedOn: 'Posted 3 Days Ago' },
        // The same job twice in one answer is kept once.
        { title: 'Support Engineer', externalPath: '/job/Austin/Support-Engineer_R1', locationsText: 'Austin, TX', postedOn: 'Posted 3 Days Ago' },
      ],
    };
    expect((await api.getCatalogueProgress({})).state).toBe('idle');
    const board = await api.addBoard({ url: 'https://initech.wd5.myworkdayjobs.com/Careers' });
    expect(board).toMatchObject({ source: 'workday', indexedAt: null, indexedJobs: 0 });

    let progress = await api.startCatalogue({});
    expect(progress.state).toBe('running');
    for (let i = 0; i < 200 && progress.state === 'running'; i += 1) {
      await new Promise((resolve) => setTimeout(resolve, 100));
      progress = await api.getCatalogueProgress({});
    }
    expect(progress).toMatchObject({ state: 'done', stopped: false });
    // Companies with no answer in this test are reported, and do not stop the rest.
    expect(progress.failed.map((f) => f.company)).not.toContain(board.company);
    expect(progress.done).toBe(progress.total);
    const after = (await api.listBoards({})).boards.find((b) => b.id === board.id)!;
    expect(after.indexedJobs).toBe(1);
    expect(after.indexedAt).not.toBeNull();
    expect((await api.stopCatalogue({})).state).toBe('done');
  }, 60_000);
});
