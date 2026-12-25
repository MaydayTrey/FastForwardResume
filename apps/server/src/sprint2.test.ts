// Sprint 2 through the real API, the real database and real files on disk.
// No model is involved: logging applications sends nothing anywhere.
import { existsSync, mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { createServer } from 'node:http';
import type { Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createClient } from '@ffr/contract';
import type { ApplicationInput, Client, ResumeVersion } from '@ffr/contract';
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
import { makePdf } from './fixtures.ts';
import { createHandlers } from './handlers.ts';
import { createLocalFileStore } from './localFileStore.ts';
import { createTextExtractor } from './textExtractor.ts';

const LINES = ['Ada Lovelace', 'ada@example.com', 'Education: BSc Mathematics, University of London', 'Skills: Python, SQL'];
const TODAY = localDate(new Date());
const daysAgo = (n: number) => addDays(TODAY, -n);

let server: Server;
let database: Database;
let api: Client;
let dir: string;
let modelCalls = 0;
let version: ResumeVersion;
let pdf: Uint8Array;

const input = (over: Partial<ApplicationInput> = {}): ApplicationInput => ({
  companyName: 'Acme',
  positionTitle: 'Data Analyst Intern',
  titleFamily: '',
  level: 'entry',
  employmentType: 'internship',
  arrangement: 'remote',
  link: 'https://example.com/jobs/1',
  source: 'linkedin',
  appliedOn: daysAgo(10),
  resumeVersionId: version.id,
  notes: 'Referred by a classmate',
  ...over,
});

beforeAll(async () => {
  dir = mkdtempSync(join(tmpdir(), 'ffr-sprint2-'));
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
          throw new Error('Sprint 2 must not call the model.');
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
}, 60_000);

afterAll(async () => {
  await new Promise((resolve) => server.close(resolve));
  await database.close();
  rmSync(dir, { recursive: true, force: true });
});

describe('RR-26 resume versions', () => {
  it('starts with none, and needs confirmed text', async () => {
    expect(await api.listResumeVersions({})).toEqual({ versions: [] });
    pdf = await makePdf(LINES);
    const resume = await api.uploadResume({ fileName: 'ada.pdf', contentBase64: Buffer.from(pdf).toString('base64') });
    await expect(api.createResumeVersion({ resumeId: resume.id, name: 'Base', milestone: '' })).rejects.toMatchObject({ code: 'text_not_confirmed', status: 422 });
    await api.confirmResumeText({ resumeId: resume.id, text: resume.extractedText });
  });

  it('creates, names and lists versions, each tied to its source file', async () => {
    const { resume } = await api.getResume({});
    version = await api.createResumeVersion({ resumeId: resume!.id, name: 'Base resume', milestone: '' });
    expect(version).toMatchObject({ name: 'Base resume', resumeId: resume!.id, fileName: 'ada.pdf', kind: 'pdf' });
    expect(version.text).toContain('Ada Lovelace');
    await expect(api.createResumeVersion({ resumeId: resume!.id, name: 'base resume', milestone: '' })).rejects.toMatchObject({ code: 'duplicate_name' });
    const second = await api.createResumeVersion({ resumeId: resume!.id, name: 'With SQL project', milestone: 'After the SQL project' });
    expect((await api.listResumeVersions({})).versions.map((v) => v.name)).toEqual(expect.arrayContaining(['Base resume', 'With SQL project']));
    expect(second.milestone).toBe('After the SQL project');
  });
});

describe('RR-27, RR-36 logging applications', () => {
  it('records every field and links one company and one position', async () => {
    const app = await api.logApplication(input());
    expect(app).toMatchObject({
      company: { name: 'Acme' },
      position: { title: 'Data Analyst Intern', titleFamily: 'Data Analyst', level: 'entry', employmentType: 'internship', arrangement: 'remote' },
      link: 'https://example.com/jobs/1',
      source: 'linkedin',
      appliedOn: daysAgo(10),
      notes: 'Referred by a classmate',
      resume: { versionId: version.id, versionName: 'Base resume', fileName: 'ada.pdf' },
      status: 'applied',
    });
  });

  it('merges duplicate spellings of a company automatically', async () => {
    await api.logApplication(input({ companyName: 'ACME, Inc.', positionTitle: 'Business Analyst', employmentType: 'full_time', appliedOn: daysAgo(5) }));
    const { companies } = await api.listCompanies({});
    expect(companies).toHaveLength(1);
    expect(companies[0]).toMatchObject({ name: 'Acme', applicationCount: 2 });
    expect(companies[0]!.positions.map((p) => p.title)).toEqual(['Business Analyst', 'Data Analyst Intern']);
  });

  it('rejects requests that do not match the contract', async () => {
    await expect(api.logApplication(input({ link: 'javascript:alert(1)' }))).rejects.toMatchObject({ code: 'invalid_request', status: 400 });
    await expect(api.logApplication(input({ companyName: '   ' }))).rejects.toMatchObject({ status: 400 });
    await expect(api.logApplication(input({ appliedOn: addDays(TODAY, 2) }))).rejects.toMatchObject({ code: 'invalid_date', status: 422 });
    expect((await api.listApplications({})).applications).toHaveLength(2);
  });

  it('merges two company records by hand', async () => {
    const other = await api.logApplication(input({ companyName: 'Acme Robotics', appliedOn: daysAgo(3) }));
    const acme = (await api.listCompanies({})).companies.find((c) => c.name === 'Acme')!;
    const { companies } = await api.mergeCompanies({ fromId: other.company.id, intoId: acme.id });
    expect(companies).toHaveLength(1);
    expect(companies[0]).toMatchObject({ name: 'Acme', applicationCount: 3 });
    // The merged application joined the matching position rather than duplicating it.
    expect(companies[0]!.positions.find((p) => p.title === 'Data Analyst Intern')!.applicationCount).toBe(2);
  });
});

describe('RR-38 the exact resume sent', () => {
  it('keeps a snapshot of text and file that later edits do not change', async () => {
    const { applications } = await api.listApplications({});
    const first = applications.find((a) => a.notes === 'Referred by a classmate' && a.position.title === 'Data Analyst Intern' && a.appliedOn === daysAgo(10))!;
    const before = await api.getResumeSnapshot({ applicationId: first.id });
    expect(before.text).toContain('Ada Lovelace');
    expect(Buffer.from(readFileSync(before.fileStoredAt)).equals(Buffer.from(pdf))).toBe(true);

    await api.updateResumeVersion({ id: version.id, name: 'Base resume v2', milestone: '', text: 'A rewritten resume with entirely new content.' });
    const after = await api.getResumeSnapshot({ applicationId: first.id });
    expect(after).toEqual(before);
    expect((await api.listApplications({})).applications.find((a) => a.id === first.id)!.resume.versionName).toBe('Base resume');

    const later = await api.logApplication(input({ companyName: 'Globex', appliedOn: daysAgo(1) }));
    const laterSnapshot = await api.getResumeSnapshot({ applicationId: later.id });
    expect(laterSnapshot).toMatchObject({ versionName: 'Base resume v2', text: 'A rewritten resume with entirely new content.' });
    expect(laterSnapshot.fileStoredAt).not.toBe(before.fileStoredAt);
  });
});

describe('RR-28 stages', () => {
  it('records dated stages and reports the latest as the status', async () => {
    const app = (await api.listApplications({})).applications.find((a) => a.company.name === 'Globex')!;
    await api.addStage({ applicationId: app.id, stage: 'assessment', occurredOn: daysAgo(1), note: 'HackerRank' });
    const updated = await api.addStage({ applicationId: app.id, stage: 'interview', occurredOn: TODAY, note: '' });
    expect(updated.stages.map((s) => s.stage)).toEqual(['applied', 'assessment', 'interview']);
    expect(updated).toMatchObject({ status: 'interview', statusSince: TODAY });
    await expect(api.addStage({ applicationId: app.id, stage: 'offer', occurredOn: daysAgo(40), note: '' })).rejects.toMatchObject({ code: 'invalid_date' });
    // "applied" cannot be added a second time: the contract does not allow it.
    await expect(api.addStage({ applicationId: app.id, stage: 'applied' as never, occurredOn: TODAY, note: '' })).rejects.toMatchObject({ status: 400 });
    const back = await api.removeStage({ applicationId: app.id, stageId: updated.stages[2]!.id! });
    expect(back.status).toBe('assessment');
  });

  it('turns unanswered applications ghosted after the set number of days', async () => {
    expect(await api.getTrackerSettings({})).toEqual({ ghostAfterDays: 30, followUpAfterDays: 7 });
    const old = await api.logApplication(input({ companyName: 'Initech', appliedOn: daysAgo(45) }));
    expect(old).toMatchObject({ status: 'ghosted', statusSince: daysAgo(15) });
    expect(old.stages.at(-1)).toMatchObject({ id: null, automatic: true });

    expect(await api.saveTrackerSettings({ ghostAfterDays: 60 })).toEqual({ ghostAfterDays: 60, followUpAfterDays: 7 });
    expect((await api.listApplications({})).applications.find((a) => a.id === old.id)!.status).toBe('applied');
    await api.saveTrackerSettings({ ghostAfterDays: 7, followUpAfterDays: 3 });
    const statuses = Object.fromEntries((await api.listApplications({})).applications.map((a) => [`${a.company.name}/${a.appliedOn}`, a.status]));
    expect(statuses[`Initech/${daysAgo(45)}`]).toBe('ghosted');
    expect(statuses[`Acme/${daysAgo(10)}`]).toBe('ghosted');
    expect(statuses[`Acme/${daysAgo(5)}`]).toBe('applied');
    await expect(api.saveTrackerSettings({ ghostAfterDays: 2 })).rejects.toMatchObject({ status: 400 });
    await api.saveTrackerSettings({ ghostAfterDays: 30 });
  });
});

describe('corrections and privacy', () => {
  it('edits a logged application without touching the resume that was sent', async () => {
    const app = (await api.listApplications({})).applications.find((a) => a.company.name === 'Globex')!;
    const before = await api.getResumeSnapshot({ applicationId: app.id });
    const { resumeVersionId: _version, ...fields } = input();
    const edited = await api.updateApplication({ ...fields, applicationId: app.id, companyName: 'Globex Corporation', positionTitle: 'Data Engineer Intern', appliedOn: daysAgo(2), source: 'referral' });
    expect(edited).toMatchObject({ company: { name: 'Globex' }, position: { title: 'Data Engineer Intern', titleFamily: 'Data Engineer' }, appliedOn: daysAgo(2), source: 'referral' });
    expect(edited.stages[0]).toMatchObject({ stage: 'applied', occurredOn: daysAgo(2) });
    expect(await api.getResumeSnapshot({ applicationId: app.id })).toEqual(before);
    const globex = (await api.listCompanies({})).companies.find((c) => c.name === 'Globex')!;
    expect(globex.positions.map((p) => p.title)).toEqual(['Data Engineer Intern']);
    await expect(api.updateApplication({ ...fields, applicationId: app.id, appliedOn: TODAY })).rejects.toMatchObject({ code: 'invalid_date' });
  });

  it('deletes an application with its stages, snapshot and file', async () => {
    const app = (await api.listApplications({})).applications.find((a) => a.company.name === 'Initech')!;
    const { fileStoredAt } = await api.getResumeSnapshot({ applicationId: app.id });
    expect(existsSync(fileStoredAt)).toBe(true);
    expect(await api.deleteApplication({ applicationId: app.id })).toEqual({ deleted: true });
    expect(existsSync(fileStoredAt)).toBe(false);
    await expect(api.getResumeSnapshot({ applicationId: app.id })).rejects.toMatchObject({ code: 'not_found', status: 404 });
    expect((await api.listCompanies({})).companies.map((c) => c.name)).toEqual(['Acme', 'Globex']);
  });

  it('never called the model', () => {
    expect(modelCalls).toBe(0);
  });
});
