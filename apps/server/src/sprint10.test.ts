// Sprint 10 through the real API and database: separate people (RR-52) and the tracker as CSV (RR-32).
// No model is involved.
import { mkdtempSync, rmSync } from 'node:fs';
import { createServer } from 'node:http';
import type { Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createClient } from '@ffr/contract';
import type { ApplicationInput, Client, ResumeVersion } from '@ffr/contract';
import { activeOwner, addDays, ensureLocalOwner, localDate, parseCsv, sharedSecrets } from '@ffr/core';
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
import { makePdf } from './fixtures.ts';
import { createHandlers } from './handlers.ts';
import { createLocalFileStore } from './localFileStore.ts';
import { createTextExtractor } from './textExtractor.ts';

const TODAY = localDate(new Date());
const daysAgo = (n: number) => addDays(TODAY, -n);

let server: Server;
let database: Database;
let api: Client;
let dir: string;
let modelCalls = 0;

const input = (version: ResumeVersion, over: Partial<ApplicationInput> = {}): ApplicationInput => ({
  companyName: 'Acme', positionTitle: 'Data Analyst Intern', titleFamily: '', level: 'entry', employmentType: 'internship', arrangement: 'remote',
  link: 'https://example.com/jobs/1', source: 'linkedin', appliedOn: daysAgo(10), resumeVersionId: version.id, notes: '=SUM(1,2) "quoted", with a comma', ...over,
});

async function resumeFor(name: string, versionName = 'Base'): Promise<ResumeVersion> {
  const pdf = await makePdf([`${name} Lovelace`, `${name.toLowerCase()}@example.com`, 'Education: BSc Mathematics, University of London', 'Skills: Python, SQL']);
  const resume = await api.uploadResume({ fileName: `${name}.pdf`, contentBase64: Buffer.from(pdf).toString('base64') });
  await api.confirmResumeText({ resumeId: resume.id, text: resume.extractedText });
  return api.createResumeVersion({ resumeId: resume.id, name: versionName, milestone: '' });
}

beforeAll(async () => {
  dir = mkdtempSync(join(tmpdir(), 'ffr-sprint10-'));
  database = await openDatabase();
  const clock = () => new Date();
  const owners = createOwnerRepository(database.db);
  const settings = createSettingsRepository(database.db);
  const first = await ensureLocalOwner(owners, clock, () => crypto.randomUUID());
  let port = 0;
  const app = createApp({
    handlers: createHandlers({
      owners,
      settings,
      secrets: sharedSecrets(createFileSecretStore(join(dir, 'secrets.json')), first.id),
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
          throw new Error('People and CSV must not call the model.');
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
    context: async () => ({ owner: await activeOwner({ owners, settings }) }),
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

let adaVersion: ResumeVersion;
let csv = '';

describe('RR-52 separate people', () => {
  it('keeps a second person\'s resume, target, tracker and saved answers apart from the first', async () => {
    expect((await api.listPeople({})).people).toMatchObject([{ name: 'Person 1', current: true }]);
    adaVersion = await resumeFor('Ada');
    await api.logApplication(input(adaVersion));
    await api.setApiKey({ apiKey: 'sk-ant-test-key-000000000000000000000000' });

    const { people } = await api.addPerson({ name: 'Grace' });
    expect(people.map((p) => [p.name, p.current])).toEqual([['Person 1', false], ['Grace', true]]);
    // Grace starts with nothing of Ada's.
    expect((await api.getResume({})).resume).toBeNull();
    expect(await api.listResumeVersions({})).toEqual({ versions: [] });
    expect((await api.listApplications({})).applications).toEqual([]);
    expect((await api.getTarget({})).target).toBeNull();
    // Keys are the installation's, so Grace does not enter one again.
    expect((await api.getApiKeyStatus({})).configured).toBe(true);

    const graceVersion = await resumeFor('Grace');
    await api.logApplication(input(graceVersion, { companyName: 'Initech' }));
    expect((await api.listApplications({})).applications.map((a) => a.company.name)).toEqual(['Initech']);

    // Back to the first person: their own data, untouched.
    await api.switchPerson({ id: people[0]!.id });
    expect((await api.getResume({})).resume?.fileName).toBe('Ada.pdf');
    expect((await api.listApplications({})).applications.map((a) => a.company.name)).toEqual(['Acme']);
    await expect(api.logApplication(input(graceVersion))).rejects.toMatchObject({ status: 404 });
    expect((await api.renamePerson({ id: people[0]!.id, name: 'Ada' })).people[0]).toMatchObject({ name: 'Ada', current: true });
    await expect(api.addPerson({ name: 'grace' })).rejects.toMatchObject({ status: 422 });
  });
});

describe('RR-32 the tracker as CSV', () => {
  it('exports one row for each application, with its stages, safe to open in a spreadsheet', async () => {
    const [application] = (await api.listApplications({})).applications;
    await api.addStage({ applicationId: application!.id, stage: 'interview', occurredOn: daysAgo(4), note: '' });
    const out = await api.exportApplications({});
    csv = out.csv;
    expect(out).toMatchObject({ count: 1, fileName: `applications-${new Date().toISOString().slice(0, 10)}.csv` });
    const rows = parseCsv(csv);
    expect(rows[0]).toEqual(['company', 'position', 'level', 'employment_type', 'arrangement', 'source', 'applied_on', 'link', 'resume_version', 'notes', 'stages']);
    expect(rows[1]).toEqual(['Acme', 'Data Analyst Intern', 'entry', 'internship', 'remote', 'linkedin', daysAgo(10), 'https://example.com/jobs/1', 'Base', '\'=SUM(1,2) "quoted", with a comma', `interview ${daysAgo(4)}`]);
  });

  it('imports into another person, skips what is already held, and reports rows it cannot read', async () => {
    const grace = (await api.listPeople({})).people.find((p) => p.name === 'Grace')!;
    await api.switchPerson({ id: grace.id });
    const [version] = (await api.listResumeVersions({})).versions;
    const extra = `${csv}Globex,Analyst,entry,full_time,hybrid,referral,${daysAgo(3)},,,,offer ${daysAgo(1)}; nonsense\r\nNo Date Co,Analyst,entry,full_time,hybrid,referral,,,,,\r\n`;
    const first = await api.importApplications({ csv: extra, resumeVersionId: version!.id });
    expect(first).toMatchObject({ added: 2, skipped: 0 });
    expect(first.errors.map((e) => e.row)).toEqual([3, 4]);
    const held = (await api.listApplications({})).applications;
    expect(held.map((a) => a.company.name).sort()).toEqual(['Acme', 'Globex', 'Initech']);
    const acme = held.find((a) => a.company.name === 'Acme')!;
    expect(acme.notes).toBe('=SUM(1,2) "quoted", with a comma');
    expect(acme.stages.map((s) => s.stage)).toEqual(['applied', 'interview']);
    expect(held.find((a) => a.company.name === 'Globex')!.stages.map((s) => s.stage)).toEqual(['applied', 'offer']);
    // The same file again adds nothing.
    expect(await api.importApplications({ csv: extra, resumeVersionId: version!.id })).toMatchObject({ added: 0, skipped: 2 });
    await expect(api.importApplications({ csv: 'name,when\r\nx,y\r\n', resumeVersionId: version!.id })).rejects.toMatchObject({ status: 422 });
    await expect(api.importApplications({ csv, resumeVersionId: adaVersion.id })).rejects.toMatchObject({ status: 404 });
    expect(modelCalls).toBe(0);
  });
});

const EMPTY_PROFILE = { contact: { name: '', email: '', phone: '', location: '', links: [] }, summary: '', education: [], experience: [], projects: [], skills: [], certifications: [] };

describe('going back to an earlier resume, and deleting a saved version', () => {
  it('makes the resume a version came from current again, with its own profile, and removes a version without touching applications', async () => {
    // Grace is current and has one resume with a version.
    const [first] = (await api.listResumeVersions({})).versions;
    const original = (await api.getResume({})).resume!;
    await api.saveProfile({ resumeId: original.id, data: { ...EMPTY_PROFILE, contact: { ...EMPTY_PROFILE.contact, name: 'Grace Hopper' } } });
    // A second upload replaces it as the current resume.
    const other = await resumeFor('Other', 'Second');
    expect((await api.getResume({})).resume?.fileName).toBe('Other.pdf');
    expect((await api.getProfile({})).profile).toBeNull();
    // Going back restores the text and the profile kept for it.
    const back = await api.useResumeVersion({ versionId: first!.id });
    expect(back.id).toBe(original.id);
    expect((await api.getResume({})).resume).toMatchObject({ id: original.id, fileName: 'Grace.pdf' });
    expect((await api.getProfile({})).profile?.data.contact.name).toBe('Grace Hopper');
    // Deleting the other version leaves applications and their copies alone.
    const before = (await api.listApplications({})).applications.length;
    expect(await api.deleteResumeVersion({ versionId: other.id })).toEqual({ deleted: true });
    expect((await api.listResumeVersions({})).versions.map((v) => v.id)).not.toContain(other.id);
    expect((await api.listApplications({})).applications).toHaveLength(before);
    await expect(api.deleteResumeVersion({ versionId: other.id })).rejects.toMatchObject({ status: 404 });
    // Another person's version cannot be used or deleted.
    await expect(api.useResumeVersion({ versionId: adaVersion.id })).rejects.toMatchObject({ status: 404 });
    await expect(api.deleteResumeVersion({ versionId: adaVersion.id })).rejects.toMatchObject({ status: 404 });
  });
});

// Sprint 11 through the API: the company page and the response rate per version. No model, no network.
describe('one company, and how each resume version has done (RR-46, RR-47, RR-31)', () => {
  it('lists companies from applications, shows one, and refuses the people search without a key', async () => {
    const version = await resumeFor('Edith', 'Edith base');
    await api.logApplication(input(version, { companyName: 'Hooli Inc.', positionTitle: 'Sales Development Representative' }));
    const interviewed = await api.logApplication(input(version, { companyName: 'Hooli', positionTitle: 'Account Executive', link: 'https://example.com/jobs/2' }));
    await api.addStage({ applicationId: interviewed.id, stage: 'interview', occurredOn: daysAgo(2), note: '' });
    const { companies } = await api.listCompanyInsights({});
    expect(companies.find((c) => c.key === 'hooli')).toMatchObject({ applications: 2, listings: 0, gathered: false });
    const view = await api.getCompanyInsight({ company: 'Hooli' });
    expect(view.applications).toMatchObject({ total: 2, responded: 1 });
    expect(view.worked).toMatchObject([{ versionName: 'Edith base', furthest: 'interview', applications: 1 }]);
    expect(view.asks).toMatchObject({ listings: 0, sampleSize: 0 });
    expect((await api.getCompanyInsight({ company: 'Hooli', role: 'Sales Development' })).applications).toMatchObject({ total: 1, responded: 0 });
    // No Bright Data key is saved here, and no listing names the company: nothing is sent.
    expect(view.people.blocked).not.toBe('');
    await expect(api.gatherCompanyPeople({ company: 'Hooli' })).rejects.toMatchObject({ code: 'invalid_settings' });
    const rates = await api.getVersionRates({});
    expect(rates.versions.find((v) => v.versionName === 'Edith base')).toMatchObject({ applications: 2, responses: 1, enough: false });
    expect(modelCalls).toBe(0);
  });
});
