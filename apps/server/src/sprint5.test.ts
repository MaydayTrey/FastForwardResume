// Sprint 5 through the real API and the real database. The model is a stub.
import { mkdtempSync, rmSync } from 'node:fs';
import { createServer } from 'node:http';
import type { Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createClient } from '@ffr/contract';
import type { Client, Profile } from '@ffr/contract';
import { ensureLocalOwner, localDate } from '@ffr/core';
import type { ModelRequest } from '@ffr/core';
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
import { createHandlers } from './handlers.ts';
import { createLocalFileStore } from './localFileStore.ts';
import { createTextExtractor } from './textExtractor.ts';

const TODAY = localDate(new Date());
const b64 = (value: string) => Buffer.from(value).toString('base64');

const RESUME = [
  'Ada Lovelace',
  'Austin, TX | ada@example.com | (512) 555-0134 | linkedin.com/in/ada',
  '',
  'Education',
  'University of Texas at Austin, BS Mathematics',
  'Aug 2023 - May 2027',
  '',
  'Experience',
  'Data Intern, Globex',
  'Jun 2025 - Aug 2025',
  '- Built weekly sales dashboards in SQL and Tableau used by forty account managers across three regions of the business.',
  '- Cleaned and joined customer records from two systems, cutting the time to produce the monthly report from days to hours.',
  '',
  'Skills',
  'SQL, Python, Tableau, Excel, statistics, public speaking, technical writing, customer research, Spanish, Git, React',
].join('\n');

const PROFILE: Profile = {
  contact: { name: 'Ada Lovelace', email: 'ada@example.com', phone: '(512) 555-0134', location: 'Austin, TX', links: ['linkedin.com/in/ada'] },
  summary: '',
  education: [{ institution: 'University of Texas at Austin', credential: 'BS', field: 'Mathematics', startDate: 'Aug 2023', endDate: 'May 2027', details: [] }],
  experience: [{ organization: 'Globex', title: 'Data Intern', location: '', startDate: 'Jun 2025', endDate: 'Aug 2025', highlights: ['Built weekly sales dashboards in SQL and Tableau.'] }],
  projects: [],
  skills: [{ name: 'SQL', category: 'Languages' }],
  certifications: [],
};
const BODY = 'You will support the sales team with reporting and analysis. Requirements: SQL, Excel and clear writing. A degree in progress is expected. '.repeat(3);
const ANSWERS = {
  about: 'I study mathematics at UT Austin and spent last summer as a data intern at Globex.',
  whyRole: 'The role asks for SQL reporting for a sales team, which is what I did at Globex.',
  whyCompany: 'The listing describes supporting the sales team with analysis.',
  strengths: 'I have built dashboards in SQL and Tableau.',
  example: 'At Globex I built weekly sales dashboards in SQL and Tableau.',
};

let server: Server;
let database: Database;
let api: Client;
let dir: string;
let resumeId = '';
let listingId = '';
const versions = { base: '', sql: '' };
const modelRequests: ModelRequest[] = [];

beforeAll(async () => {
  dir = mkdtempSync(join(tmpdir(), 'ffr-sprint5-'));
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
          return { output: ANSWERS, model: request.model, inputTokens: 1200, outputTokens: 400 };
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

  const resume = await api.uploadResume({ fileName: 'ada.txt', contentBase64: b64(RESUME) });
  resumeId = resume.id;
  await api.confirmResumeText({ resumeId, text: resume.extractedText });
}, 60_000);

afterAll(async () => {
  await new Promise((resolve) => server.close(resolve));
  await database.close();
  rmSync(dir, { recursive: true, force: true });
});

describe('RR-14 parser view', () => {
  it('shows the sections, dates and contact details a parser recovers, with no model call', async () => {
    const view = await api.getParserView({ resumeId });
    expect(view.contact).toMatchObject({ name: 'Ada Lovelace', email: 'ada@example.com', phone: '(512) 555-0134', location: 'Austin, TX' });
    expect(view.sections.map((s) => s.kind)).toEqual(['education', 'experience', 'skills']);
    expect(view.dates.map((d) => d.section)).toEqual(['Education', 'Experience']);
    expect(view.problems).toEqual([]);
    expect(modelRequests).toHaveLength(0);
    await expect(api.getParserView({ resumeId: crypto.randomUUID() })).rejects.toMatchObject({ code: 'not_found' });
  });

  it('lists layout problems with a fix after the text changes', async () => {
    await api.confirmResumeText({ resumeId, text: RESUME.replace('Experience', 'E X P E R I E N C E').replace(' | ada@example.com', '') });
    const view = await api.getParserView({ resumeId });
    expect(view.problems.map((p) => p.id)).toEqual(['no_email', 'spaced_letters', 'missing_experience']);
    expect(view.problems.every((p) => p.fix !== '')).toBe(true);
    await api.confirmResumeText({ resumeId, text: RESUME });
  });
});

describe('RR-19 investment and what may change', () => {
  it('defaults to six variants with work experience off, and keeps what is saved', async () => {
    const start = await api.getInvestmentPlan({});
    expect(start).toMatchObject({ savedAt: null, plan: { variants: 6, workExperience: false } });
    const saved = await api.saveInvestmentPlan({ ...start.plan, timeframe: { amount: 1, unit: 'years' }, hoursPerWeek: 12, education: { certification: true, bachelors: false, masters: true, college: 'UT Austin' }, variants: 3 });
    expect(saved).toMatchObject({ weeks: 52, totalHours: 624 });
    expect((await api.getInvestmentPlan({})).plan).toMatchObject({ variants: 3, hoursPerWeek: 12, education: { masters: true, college: 'UT Austin' } });
    await expect(api.saveInvestmentPlan({ ...start.plan, variants: 11 })).rejects.toMatchObject({ status: 400 });
  });
});

describe('RR-41 application kit', () => {
  it('gathers copy-ready details from the profile and names the resume version to attach', async () => {
    const listing = await api.addListing({ title: 'Sales Operations Intern', company: 'Initech', link: 'https://example.com/jobs/7', location: 'Austin, TX', arrangement: 'hybrid', text: BODY, origin: 'pasted', sourceFileName: '' });
    listingId = listing.id;
    const empty = await api.getKit({ listingId });
    expect(empty).toMatchObject({ profile: null, answers: [], resumeVersionId: null, versions: [], applicationId: null, applyLink: 'https://example.com/jobs/7', canDraft: true });

    await api.saveProfile({ resumeId, data: PROFILE });
    versions.base = (await api.createResumeVersion({ resumeId, name: 'Base', milestone: '' })).id;
    versions.sql = (await api.createResumeVersion({ resumeId, name: 'With SQL', milestone: 'After the SQL course' })).id;
    await api.saveApplicantDetails({ authorizedToWork: 'yes', needsSponsorship: 'no', willingToRelocate: '', availableFrom: 'June 2027', graduation: 'Spring 2027', gpa: '3.71', desiredPay: '' });

    const kit = await api.getKit({ listingId });
    expect(kit.profile).toEqual(PROFILE);
    expect(kit.details).toMatchObject({ authorizedToWork: 'yes', graduation: 'Spring 2027' });
    // The newest version is offered until the user chooses one.
    expect(kit.resumeVersionId).toBe(versions.sql);
    expect(kit.versions.map((v) => v.name)).toEqual(['With SQL', 'Base']);
    expect((await api.chooseKitResume({ listingId, resumeVersionId: versions.base })).resumeVersionId).toBe(versions.base);
    await expect(api.getKit({ listingId: crypto.randomUUID() })).rejects.toMatchObject({ code: 'not_found' });
  });

  it('gives the helper the uploaded file of the version chosen for the page’s listing, and the form’s fields filled from the profile (RR-44)', async () => {
    // The page is the listing's own address with tracking added.
    const file = await api.getResumeForPage({ url: 'https://example.com/jobs/7?src=x' });
    expect(file).toMatchObject({ fileName: 'ada.txt', mime: 'text/plain', why: '' });
    expect(file.what).toContain('Base');
    expect(Buffer.from(file.base64, 'base64').toString('utf8')).toBe(RESUME);
    // A page that matches no listing gets the current resume.
    expect((await api.getResumeForPage({ url: 'https://other.example/apply' })).what).toBe('your current resume');
    const plan = await api.planFormFill({ url: 'https://example.com/jobs/7', fields: [
      { id: 'a', label: 'Email', name: '', type: 'email', options: [], required: true },
      { id: 'b', label: 'Resume/CV', name: '', type: 'file', options: [], required: true },
      { id: 'c', label: 'Authorized to work in the US?', name: '', type: 'select', options: ['Yes', 'No'], required: true },
    ] });
    expect(plan.listing).toMatchObject({ title: 'Sales Operations Intern', company: 'Initech' });
    expect(plan.resumeVersion).toBe('Base');
    expect(plan.fills).toEqual([{ id: 'a', value: PROFILE.contact.email, from: 'your profile' }, { id: 'c', value: 'Yes', from: 'your saved answers' }]);
    expect(plan.attach).toEqual(['b']);
  });

  it('drafts answers once, sending the listing and the profile without contact details', async () => {
    await expect(api.draftKitAnswers({ listingId })).rejects.toMatchObject({ code: 'notice_not_acknowledged' });
    expect(modelRequests).toHaveLength(0);
    const notice = await api.getPrivacyNotice({});
    expect(notice.version).toBe(16);
    expect(notice.sentToProvider.some((item) => /application answers/i.test(item.what))).toBe(true);
    await api.acknowledgePrivacyNotice({ version: notice.version });

    const kit = await api.draftKitAnswers({ listingId });
    expect(kit.answers.map((a) => a.id)).toEqual(['about', 'whyRole', 'whyCompany', 'strengths', 'example']);
    expect(kit.answers[4]).toMatchObject({ question: 'Describe a project or experience relevant to this role.', answer: ANSWERS.example });
    expect(kit).toMatchObject({ answersEdited: false });
    expect(kit.answersDraftedAt).not.toBeNull();

    expect(modelRequests).toHaveLength(1);
    const sent = modelRequests[0]!.prompt;
    expect(sent).toContain('Sales Operations Intern');
    expect(sent).toContain('University of Texas at Austin');
    for (const secret of ['Ada Lovelace', 'ada@example.com', '555-0134', 'linkedin.com/in/ada', 'Spring 2027', 'June 2027', '3.71', 'test-key']) expect(sent).not.toContain(secret);

    // The same listing and profile are not sent twice.
    await api.draftKitAnswers({ listingId });
    expect(modelRequests).toHaveLength(1);
  });

  it('keeps the user’s own wording of an answer', async () => {
    const kit = await api.saveKitAnswers({ listingId, answers: [{ id: 'about', answer: '  My own words.  ' }] });
    expect(kit.answers[0]).toMatchObject({ id: 'about', answer: 'My own words.' });
    expect(kit.answers[1]!.answer).toBe(ANSWERS.whyRole);
    expect(kit.answersEdited).toBe(true);
    expect((await api.listListings({})).kits).toEqual([{ listingId, hasAnswers: true, applicationId: null }]);
  });

  it('does not draft from a listing with too little text', async () => {
    const short = await api.addListing({ title: 'Analyst Intern', company: 'Hooli', link: '', location: '', arrangement: null, text: 'Apply on our site.', origin: 'pasted', sourceFileName: '' });
    expect((await api.getKit({ listingId: short.id })).canDraft).toBe(false);
    await expect(api.draftKitAnswers({ listingId: short.id })).rejects.toMatchObject({ code: 'listing_too_short' });
    expect(modelRequests).toHaveLength(1);
  });
});

describe('RR-42 applying logs itself', () => {
  it('creates the application with company, position and resume snapshot filled in', async () => {
    const { application, kit } = await api.confirmApplied({ listingId, resumeVersionId: versions.base, appliedOn: null });
    expect(application).toMatchObject({
      company: { name: 'Initech' },
      position: { title: 'Sales Operations Intern', arrangement: 'hybrid' },
      link: 'https://example.com/jobs/7',
      source: 'other',
      appliedOn: TODAY,
      status: 'applied',
      resume: { versionId: versions.base, versionName: 'Base', fileName: 'ada.txt' },
    });
    expect(kit).toMatchObject({ applicationId: application.id, appliedOn: TODAY, resumeVersionId: versions.base });
    const snapshot = await api.getResumeSnapshot({ applicationId: application.id });
    expect(snapshot).toMatchObject({ versionName: 'Base', text: RESUME });
    expect((await api.listApplications({})).applications.map((a) => a.id)).toEqual([application.id]);
    expect((await api.listListings({})).kits[0]).toMatchObject({ listingId, applicationId: application.id });
  });

  it('does not log the same listing twice, and can be logged again once the application is deleted', async () => {
    await expect(api.confirmApplied({ listingId, resumeVersionId: versions.sql, appliedOn: null })).rejects.toMatchObject({ code: 'already_applied' });
    const [first] = (await api.listApplications({})).applications;
    await api.deleteApplication({ applicationId: first!.id });
    expect(await api.getKit({ listingId })).toMatchObject({ applicationId: null, appliedOn: null });
    expect((await api.listListings({})).kits[0]!.applicationId).toBeNull();
    const again = await api.confirmApplied({ listingId, resumeVersionId: versions.sql, appliedOn: TODAY, arrangement: 'remote' });
    expect(again.application.resume.versionName).toBe('With SQL');
    // The listing says hybrid, so that stands whatever is passed.
    expect(again.application.position.arrangement).toBe('hybrid');

    // Where the listing does not say, the user's answer is used.
    const silent = await api.addListing({ title: 'Data Intern', company: 'Vandelay', link: '', location: '', arrangement: null, text: BODY, origin: 'pasted', sourceFileName: '' });
    const logged = await api.confirmApplied({ listingId: silent.id, resumeVersionId: versions.base, appliedOn: null, arrangement: 'on_site' });
    expect(logged.application).toMatchObject({ company: { name: 'Vandelay' }, position: { arrangement: 'on_site' }, link: '' });
    await api.deleteApplication({ applicationId: logged.application.id });
    await api.deleteListing({ listingId: silent.id });
    await expect(api.confirmApplied({ listingId, resumeVersionId: crypto.randomUUID(), appliedOn: null })).rejects.toMatchObject({ code: 'already_applied' });
  });

  it('removes the kit with its listing and leaves the application', async () => {
    await api.deleteListing({ listingId });
    expect((await api.listListings({})).kits).toEqual([]);
    expect((await api.listApplications({})).applications).toHaveLength(1);
  });
});
