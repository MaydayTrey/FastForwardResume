// Sprint 1 through the real API, the real file readers and the real database.
// Only the model is stubbed (definition of done: "recorded or stubbed responses").
import { mkdtempSync, readdirSync, readFileSync, rmSync } from 'node:fs';
import { createServer } from 'node:http';
import type { Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createClient } from '@ffr/contract';
import type { Client, Profile } from '@ffr/contract';
import { ensureLocalOwner, ModelFailure } from '@ffr/core';
import type { ModelRequest } from '@ffr/core';
import {
  createModelCallRepository,
  createOwnerRepository,
  createProfileRepository,
  createResumeRepository,
  createSettingsRepository,
  createTargetRepository,
  createApplicationRepository,
  createBoardRepository,
  createCatalogueRepository,
  createCompanyRepository,
  createRequirementsRepository,
  createKitRepository,
  createListingRepository,
  createPositionRepository,
  createResumeVersionRepository,
  openDatabase,
} from '@ffr/storage';
import type { Database } from '@ffr/storage';
import { createApp } from './app.ts';
import { createFileSecretStore } from './fileSecretStore.ts';
import { makeDocx, makePdf } from './fixtures.ts';
import { createHandlers } from './handlers.ts';
import { createLocalFileStore } from './localFileStore.ts';
import { createTextExtractor } from './textExtractor.ts';

const LINES = ['Ada Lovelace', 'ada@example.com', 'Education: BSc Mathematics, University of London', 'Skills: Python, SQL'];
const KEY = 'sk-ant-api03-abcdefghijklmnopqrstuvwxyz-WXYZ';
const PROFILE: Profile = {
  contact: { name: 'Ada Lovelace', email: 'ada@example.com', phone: '', location: '', links: [] },
  summary: '',
  education: [{ institution: 'University of London', credential: 'BSc', field: 'Mathematics', startDate: '', endDate: '', details: [] }],
  experience: [],
  projects: [],
  skills: [{ name: 'Python', category: 'Languages' }, { name: 'SQL', category: 'Languages' }],
  certifications: [],
};
const TITLES = {
  titles: ['Business Intelligence Intern', 'Analytics Intern', 'Reporting Analyst Intern'].map((title) => ({
    title,
    description: `Day-to-day work of a ${title}.`,
    typicalSeniority: 'Students and recent graduates',
    differenceFromTarget: 'Same role, different name',
  })),
};

let server: Server;
let database: Database;
let api: Client;
let dir: string;
let modelReply: unknown;
const modelRequests: ModelRequest[] = [];
const base64 = (bytes: Uint8Array) => Buffer.from(bytes).toString('base64');

beforeAll(async () => {
  dir = mkdtempSync(join(tmpdir(), 'ffr-sprint1-'));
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
        complete: async (request) => {
          modelRequests.push(request);
          if (modelReply instanceof ModelFailure) throw modelReply;
          return { output: modelReply, model: request.model, inputTokens: 10, outputTokens: 5 };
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
});

afterAll(async () => {
  server.close();
  await database.close();
  rmSync(dir, { recursive: true, force: true });
});

describe('resume upload (RR-2)', () => {
  it('starts with no resume, profile or target', async () => {
    expect(await api.getResume({})).toEqual({ resume: null });
    expect(await api.getProfile({})).toEqual({ profile: null });
    expect(await api.getTarget({})).toEqual({ target: null });
  });

  it('reads a PDF', async () => {
    const resume = await api.uploadResume({ fileName: 'ada.pdf', contentBase64: base64(makePdf(LINES)) });
    expect(resume.kind).toBe('pdf');
    for (const line of LINES) expect(resume.extractedText).toContain(line);
  });

  it('reads a Word document', async () => {
    const resume = await api.uploadResume({ fileName: 'ada.docx', contentBase64: base64(await makeDocx(LINES)) });
    expect(resume.kind).toBe('docx');
    for (const line of LINES) expect(resume.extractedText).toContain(line);
  });

  it('reads plain text and keeps every original on disk', async () => {
    const resume = await api.uploadResume({ fileName: 'ada.txt', contentBase64: base64(new TextEncoder().encode(LINES.join('\n'))) });
    expect(resume).toMatchObject({ kind: 'text', extractedText: LINES.join('\n'), textConfirmedAt: null });

    const ownerFolder = join(dir, 'uploads', readdirSync(join(dir, 'uploads'))[0]!);
    const kept = readdirSync(ownerFolder);
    expect(kept.map((name) => name.split('.').pop()).sort()).toEqual(['docx', 'pdf', 'txt']);
    expect(readFileSync(join(ownerFolder, `${resume.id}.txt`), 'utf8')).toBe(LINES.join('\n'));
    expect((await api.getResume({})).resume?.id).toBe(resume.id);
  });

  it('explains a file it cannot use', async () => {
    await expect(api.uploadResume({ fileName: 'photo.png', contentBase64: base64(new Uint8Array([0x89, 0x50, 0x4e, 0x47])) })).rejects.toMatchObject({ code: 'unsupported_file', status: 422 });
    await expect(api.uploadResume({ fileName: 'bad.pdf', contentBase64: base64(new TextEncoder().encode('%PDF-1.4 not really a pdf')) })).rejects.toMatchObject({ code: 'unsupported_file' });
  });
});

describe('profile (RR-3) and the model-call layer (RR-49)', () => {
  it('will not build a profile from unconfirmed text', async () => {
    const { resume } = await api.getResume({});
    await expect(api.extractProfile({ resumeId: resume!.id })).rejects.toMatchObject({ code: 'text_not_confirmed' });
  });

  it('sends nothing until the privacy notice is confirmed', async () => {
    const { resume } = await api.getResume({});
    await api.confirmResumeText({ resumeId: resume!.id, text: resume!.extractedText });
    await expect(api.extractProfile({ resumeId: resume!.id })).rejects.toMatchObject({ code: 'notice_not_acknowledged' });
    const notice = await api.getPrivacyNotice({});
    await api.acknowledgePrivacyNotice({ version: notice.version });
  });

  it('asks for an API key before calling the model', async () => {
    const { resume } = await api.getResume({});
    await expect(api.extractProfile({ resumeId: resume!.id })).rejects.toMatchObject({ code: 'api_key_missing' });
    expect(modelRequests).toHaveLength(0);
  });

  it('builds the profile once, stores it, and reuses the stored result', async () => {
    await api.setApiKey({ apiKey: KEY });
    modelReply = PROFILE;
    const { resume } = await api.getResume({});

    const record = await api.extractProfile({ resumeId: resume!.id });
    expect(record).toMatchObject({ origin: 'extracted', data: PROFILE });
    expect(modelRequests).toHaveLength(1);
    expect(modelRequests[0]).toMatchObject({ apiKey: KEY, model: 'stub-model' });

    await api.extractProfile({ resumeId: resume!.id });
    expect(modelRequests).toHaveLength(1);
    expect((await api.getProfile({})).profile).toMatchObject({ data: PROFILE });
  });

  it('saves the user\'s corrections', async () => {
    const { resume } = await api.getResume({});
    const edited = { ...PROFILE, skills: [...PROFILE.skills, { name: 'Tableau', category: 'Tools' }] };
    expect(await api.saveProfile({ resumeId: resume!.id, data: edited })).toMatchObject({ origin: 'edited', data: edited });
    expect((await api.getProfile({})).profile?.data.skills).toHaveLength(3);
  });

  it('reports a rejected key in words the user can act on, and never echoes the key', async () => {
    const fresh = await api.uploadResume({ fileName: 'other.txt', contentBase64: base64(new TextEncoder().encode('A different resume with enough text in it.')) });
    await api.confirmResumeText({ resumeId: fresh.id, text: fresh.extractedText });
    modelReply = new ModelFailure('key_rejected', 'rejected');
    const error = await api.extractProfile({ resumeId: fresh.id }).catch((e: unknown) => e as Error);
    expect(error).toMatchObject({ code: 'api_key_rejected' });
    expect((error as Error).message).not.toContain(KEY);
  });
});

describe('target and titles (RR-4, RR-6, RR-7)', () => {
  it('rejects an incomplete target', async () => {
    await expect(
      api.saveTarget({ title: 'Data Analyst', level: 'entry', employmentType: 'internship', arrangements: [], location: '' }),
    ).rejects.toMatchObject({ status: 400 });
  });

  it('saves the target, finds alternate titles and saves the chosen ones', async () => {
    const target = await api.saveTarget({ title: 'Data Analyst', level: 'entry', employmentType: 'internship', arrangements: ['remote', 'on_site'], location: 'Austin, TX' });
    expect(target).toMatchObject({ title: 'Data Analyst', suggestedTitles: [], chosenTitles: [] });

    modelReply = TITLES;
    const discovered = await api.discoverTitles({});
    expect(discovered.suggestedTitles).toHaveLength(3);
    expect(discovered.suggestedTitles[0]).toMatchObject({ title: 'Business Intelligence Intern', typicalSeniority: 'Students and recent graduates' });

    const chosen = await api.chooseTitles({ titles: ['Analytics Intern', 'Reporting Analyst Intern'] });
    expect(chosen.chosenTitles).toEqual(['Analytics Intern', 'Reporting Analyst Intern']);
    expect((await api.getTarget({})).target?.chosenTitles).toEqual(['Analytics Intern', 'Reporting Analyst Intern']);

    await expect(api.chooseTitles({ titles: ['Made Up Title'] })).rejects.toMatchObject({ code: 'unknown_title' });
  });
});
