// Sprint 3 through the real API and the real database. No model is involved.
import { mkdtempSync, rmSync } from 'node:fs';
import { createServer } from 'node:http';
import type { Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createClient } from '@ffr/contract';
import type { Client, OutcomeFilter, OutcomeNode, Stage } from '@ffr/contract';
import { addDays, ensureLocalOwner, localDate } from '@ffr/core';
import {
  createApplicationRepository,
  createBoardRepository,
  createCatalogueRepository,
  createCompanyRepository,
  createRequirementsRepository,
  createKitRepository,
  createListingRepository,
  createModelCallRepository,
  createOwnerRepository,
  createPositionRepository,
  createProfileRepository,
  createResumeRepository,
  createResumeVersionRepository,
  createSettingsRepository,
  createTargetRepository,
  openDatabase,
} from '@ffr/storage';
import type { Database } from '@ffr/storage';
import { createApp } from './app.ts';
import { createFileSecretStore } from './fileSecretStore.ts';
import { makeDocx, makePdf } from './fixtures.ts';
import { createHandlers } from './handlers.ts';
import { createLocalFileStore } from './localFileStore.ts';
import { createTextExtractor } from './textExtractor.ts';

const TODAY = localDate(new Date());
const daysAgo = (n: number) => addDays(TODAY, -n);
const ANY: OutcomeFilter = { resumeVersionId: null, companyId: null, title: '', from: null, to: null };
const b64 = (value: string | Uint8Array) => Buffer.from(value).toString('base64');

let server: Server;
let database: Database;
let api: Client;
let dir: string;
let modelCalls = 0;
const versions: Record<'base' | 'sql', string> = { base: '', sql: '' };

async function log(company: string, title: string, applied: number, version: 'base' | 'sql', stages: [Exclude<Stage, 'applied'>, number][] = []) {
  const app = await api.logApplication({ companyName: company, positionTitle: title, titleFamily: '', level: 'entry', employmentType: 'full_time', arrangement: 'remote', link: '', source: 'linkedin', appliedOn: daysAgo(applied), resumeVersionId: versions[version], notes: '' });
  for (const [stage, ago] of stages) await api.addStage({ applicationId: app.id, stage, occurredOn: daysAgo(ago), note: '' });
  return app;
}

beforeAll(async () => {
  dir = mkdtempSync(join(tmpdir(), 'ffr-sprint3-'));
  database = await openDatabase();
  const clock = () => new Date();
  const owner = await ensureLocalOwner(createOwnerRepository(database.db), clock, () => crypto.randomUUID());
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
      http: { getJson: async () => { throw new Error('No network in tests.'); } },
      modelCalls: createModelCallRepository(database.db),
      provider: {
        complete: async () => {
          modelCalls += 1;
          throw new Error('Sprint 3 must not call the model.');
        },
      },
      extractor: createTextExtractor(),
      files: createLocalFileStore(join(dir, 'uploads')),
      clock,
      newId: () => crypto.randomUUID(),
      environmentKey: () => undefined,
      model: 'stub-model',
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

  const resume = await api.uploadResume({ fileName: 'ada.txt', contentBase64: b64('Ada Lovelace\nEducation: BSc Mathematics\nSkills: Python, SQL') });
  await api.confirmResumeText({ resumeId: resume.id, text: resume.extractedText });
  versions.base = (await api.createResumeVersion({ resumeId: resume.id, name: 'Base', milestone: '' })).id;
  versions.sql = (await api.createResumeVersion({ resumeId: resume.id, name: 'With SQL', milestone: '' })).id;
}, 60_000);

afterAll(async () => {
  await new Promise((resolve) => server.close(resolve));
  await database.close();
  rmSync(dir, { recursive: true, force: true });
});

const shape = (node: OutcomeNode): unknown => [node.kind, node.count, ...node.children.map(shape)];

describe('RR-29 outcome tree', () => {
  it('is an empty root before any application is logged', async () => {
    expect(await api.getOutcomeTree(ANY)).toEqual({ total: 0, root: { id: 'applications', kind: 'applications', count: 0, applicationIds: [], children: [] }, totals: [] });
  });

  it('branches through assessment and interview to each outcome with counts', async () => {
    await log('Globex', 'Data Analyst', 80, 'base', [['assessment', 73], ['interview', 60], ['offer', 40]]);
    await log('Globex', 'Data Analyst', 20, 'sql', [['assessment', 15], ['interview', 3]]);
    await log('Initech', 'Junior Data Analyst', 75, 'base');
    await log('Initech', 'Business Analyst', 25, 'sql', [['assessment', 20], ['rejected', 12]]);
    await log('Hooli', 'Reporting Analyst', 60, 'base', [['rejected', 50]]);
    await log('Hooli', 'Data Analyst', 22, 'sql', [['interview', 12], ['withdrawn', 4]]);
    await log('Acme', 'Business Analyst', 10, 'sql');
    const tree = await api.getOutcomeTree(ANY);
    expect(tree.total).toBe(7);
    expect(shape(tree.root)).toEqual([
      'applications', 7,
      ['assessment', 3, ['interview', 2, ['offer', 1], ['in_progress', 1]], ['rejected', 1]],
      ['interview', 1, ['withdrawn', 1]],
      ['in_progress', 1],
      ['rejected', 1],
      ['ghosted', 1],
    ]);
    expect(tree.totals).toEqual([
      { kind: 'in_progress', count: 2 },
      { kind: 'rejected', count: 2 },
      { kind: 'offer', count: 1 },
      { kind: 'withdrawn', count: 1 },
      { kind: 'ghosted', count: 1 },
    ]);
  });

  it('lists the applications in a node and filters the tree', async () => {
    const { applications } = await api.listApplications({});
    const tree = await api.getOutcomeTree(ANY);
    const ghosted = tree.root.children.find((c) => c.kind === 'ghosted')!;
    expect(applications.filter((a) => ghosted.applicationIds.includes(a.id)).map((a) => a.company.name)).toEqual(['Initech']);

    const globex = applications.find((a) => a.company.name === 'Globex')!.company.id;
    expect((await api.getOutcomeTree({ ...ANY, companyId: globex })).root.count).toBe(2);
    expect((await api.getOutcomeTree({ ...ANY, resumeVersionId: versions.base })).root.count).toBe(3);
    expect((await api.getOutcomeTree({ ...ANY, title: 'business' })).root.count).toBe(2);
    expect((await api.getOutcomeTree({ ...ANY, from: daysAgo(30), to: daysAgo(15) })).root.count).toBe(3);
    await expect(api.getOutcomeTree({ ...ANY, from: 'yesterday' })).rejects.toMatchObject({ status: 400 });
  });
});

describe('RR-37 resumes that worked', () => {
  it('finds each resume used for a company or position and how far it got', async () => {
    const byCompany = await api.findProvenResumes({ query: 'globex' });
    expect(byCompany.matched).toBe(2);
    expect(byCompany.resumes.map((r) => [r.versionName, r.furthest, r.applications, r.reached.interview])).toEqual([['Base', 'offer', 1, 1], ['With SQL', 'interview', 1, 1]]);
    const byPosition = await api.findProvenResumes({ query: 'Data Analyst' });
    expect(byPosition.matched).toBe(4);
    expect(byPosition.resumes.find((r) => r.versionName === 'With SQL')).toMatchObject({ applications: 2, furthest: 'interview', reached: { assessment: 1, interview: 2, offer: 0 } });
    expect(await api.findProvenResumes({ query: 'nowhere' })).toEqual({ query: 'nowhere', matched: 0, resumes: [] });
  });
});

describe('RR-30 follow-ups', () => {
  it('lists applications due a follow-up and drops them once it is logged', async () => {
    const before = await api.getFollowUps({});
    expect(before.followUpAfterDays).toBe(7);
    expect(before.due.map((d) => [d.application.company.name, d.daysWaiting])).toEqual([['Acme', 10]]);
    expect(before.due[0]).toMatchObject({ waitingSince: daysAgo(10), ghostsOn: addDays(TODAY, 20) });

    const done = await api.addStage({ applicationId: before.due[0]!.application.id, stage: 'follow_up', occurredOn: TODAY, note: 'Emailed the recruiter' });
    expect(done.stages.at(-1)).toMatchObject({ stage: 'follow_up', occurredOn: TODAY, note: 'Emailed the recruiter' });
    expect((await api.getFollowUps({})).due).toEqual([]);
  });

  it('follows the reminder setting', async () => {
    expect(await api.saveTrackerSettings({ ghostAfterDays: 30, followUpAfterDays: 3 })).toEqual({ ghostAfterDays: 30, followUpAfterDays: 3 });
    expect((await api.getFollowUps({})).due.map((d) => d.application.company.name)).toEqual(['Globex']);
    await expect(api.saveTrackerSettings({ ghostAfterDays: 10, followUpAfterDays: 10 })).rejects.toMatchObject({ code: 'invalid_settings', status: 422 });
  });
});

describe('RR-9 adding listings', () => {
  const PASTED = 'Data Analyst Intern\nAcme Analytics\nAustin, TX (Hybrid)\n\nYou will write SQL and build dashboards.\nApply: https://jobs.example.com/acme/123';

  it('reads pasted text into a listing to check, then saves it', async () => {
    expect((await api.listListings({})).listings).toEqual([]);
    const draft = await api.draftListingFromText({ text: PASTED });
    expect(draft).toMatchObject({ title: 'Data Analyst Intern', company: 'Acme Analytics', link: 'https://jobs.example.com/acme/123', arrangement: 'hybrid', origin: 'pasted' });
    expect((await api.listListings({})).listings).toEqual([]);
    const saved = await api.addListing(draft);
    expect(saved).toMatchObject({ title: 'Data Analyst Intern', company: 'Acme Analytics', link: 'https://jobs.example.com/acme/123' });
    await expect(api.addListing(draft)).rejects.toMatchObject({ code: 'duplicate_listing', status: 422 });
  });

  it('reads saved files: a web page, a PDF and a Word document', async () => {
    const html = '<html><head><title>BI Developer at Initech</title></head><body><h1>BI Developer</h1><p>Fully remote. Build reports.</p></body></html>';
    expect(await api.draftListingFromFile({ fileName: 'initech.html', contentBase64: b64(html) })).toMatchObject({ title: 'BI Developer', company: 'Initech', arrangement: 'remote', origin: 'file', sourceFileName: 'initech.html' });
    const lines = ['Operations Analyst', 'Wonka', 'On-site in Chicago. Support the finance team.'];
    for (const [fileName, bytes] of [['job.pdf', await makePdf(lines)], ['job.docx', await makeDocx(lines)]] as const) {
      const draft = await api.draftListingFromFile({ fileName, contentBase64: b64(bytes) });
      expect(draft, fileName).toMatchObject({ title: 'Operations Analyst', company: 'Wonka', arrangement: 'on_site' });
    }
    await expect(api.draftListingFromFile({ fileName: 'x.png', contentBase64: b64('nope') })).rejects.toMatchObject({ code: 'unsupported_file' });
  });

  it('imports a batch file of many listings and reports what it skipped', async () => {
    const csv = 'title,company,url,description\nData Analyst,Globex,https://example.com/1,"SQL, Excel"\nBusiness Analyst,Hooli,https://example.com/2,Requirements\n,Nobody,https://example.com/3,No title\nData Analyst Intern,Acme Analytics,https://jobs.example.com/acme/123,Already added\n';
    const result = await api.importListings({ fileName: 'jobs.csv', contentBase64: b64(csv) });
    expect(result.added.map((l) => [l.title, l.company, l.link])).toEqual([['Data Analyst', 'Globex', 'https://example.com/1'], ['Business Analyst', 'Hooli', 'https://example.com/2']]);
    expect(result).toMatchObject({ duplicates: 1, skipped: [{ row: 3, reason: 'No job title.' }] });
    const { listings } = await api.listListings({});
    expect(listings).toHaveLength(3);
    expect(listings.every((l) => l.title !== '' && l.company !== '' && l.link.startsWith('https://'))).toBe(true);
    await expect(api.importListings({ fileName: 'jobs.json', contentBase64: b64('{oops') })).rejects.toMatchObject({ code: 'invalid_listing' });
  });

  it('deletes a listing', async () => {
    const { listings } = await api.listListings({});
    expect(await api.deleteListing({ listingId: listings[0]!.id })).toEqual({ deleted: true });
    expect((await api.listListings({})).listings).toHaveLength(2);
    await expect(api.deleteListing({ listingId: listings[0]!.id })).rejects.toMatchObject({ code: 'not_found', status: 404 });
  });
});

describe('privacy', () => {
  it('never called the model', () => {
    expect(modelCalls).toBe(0);
  });
});
