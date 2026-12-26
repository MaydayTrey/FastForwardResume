// Sprint 8 (finishing the loop) through the real API and the real database. The model is a stub that answers each task.
import { mkdtempSync, rmSync } from 'node:fs';
import { createServer } from 'node:http';
import type { Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createClient } from '@ffr/contract';
import type { Client, Profile } from '@ffr/contract';
import { ensureLocalOwner } from '@ffr/core';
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
const LISTING_REQUIREMENTS = {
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
// r1 SQL, r2 Bachelor's degree, r3 Tableau, r4 1+ years experience, r5 Tableau Desktop Specialist, r6 Portfolio; k1 work authorisation.
const MATCH = {
  requirements: [
    { id: 'r1', coverage: 'exact', evidence: 'dashboards in SQL and Tableau', note: '' },
    { id: 'r2', coverage: 'near', evidence: 'BS Mathematics, Aug 2023 - May 2027', note: 'Write "Bachelor of Science, expected May 2027".' },
    { id: 'r3', coverage: 'exact', evidence: 'SQL and Tableau', note: '' },
    { id: 'r4', coverage: 'missing', evidence: 'should be dropped', note: 'One summer internship only.' },
    { id: 'r5', coverage: 'missing', evidence: '', note: '' },
    // r6 is left out, and an id that was never asked about is returned.
    { id: 'r99', coverage: 'exact', evidence: 'nothing', note: '' },
  ],
  knockouts: [{ id: 'k1', status: 'unknown', note: 'A resume does not say.' }],
};
const RECRUITER = { verdict: 'advance', summary: 'Clear match for an analyst internship. The Globex dashboards carry it.', reasons: [{ weighs: 'for', point: 'Relevant internship with numbers.', evidence: 'used by forty account managers' }, { weighs: 'against', point: 'No summary line.', evidence: 'Nothing above Education.' }] };
const MANAGER = { verdict: 'reject', summary: 'One short internship and no project of their own. I would want to see independent work.', reasons: [{ weighs: 'against', point: 'No project shows independent work.', evidence: 'There is no Projects section.' }] };
const ADDITIONS = {
  additions: [
    { field: 'certification', name: 'Tableau Desktop Specialist', what: 'Study for and sit the Tableau Desktop Specialist exam.', effortHours: 40, prerequisites: ['', 'Basic Tableau'], answers: [], covers: ['g3'] },
    { field: 'project', name: 'Sales dashboard from public retail data', what: 'Build and publish a dashboard.', effortHours: 30, prerequisites: [], answers: [], covers: ['g4', 'g4', 'g99'] },
    { field: 'work_experience', name: 'Analyst internship', what: 'Hold a second internship.', effortHours: 400, prerequisites: [], answers: [], covers: ['g2'] },
    { field: 'skill', name: 'Invented', what: 'Rests on nothing asked for.', effortHours: 10, prerequisites: [], answers: [], covers: ['g77'] },
    { field: 'bachelors', name: 'Finish the degree', what: 'Complete the BS.', effortHours: 3000, prerequisites: [], answers: [], covers: ['g1'] },
    { field: 'skill', name: 'Year of part-time analysis work', what: 'Too large for the plan.', effortHours: 5000, prerequisites: [], answers: [], covers: ['g2'] },
  ],
};
const RIVAL = {
  rival: { headline: 'Third-year statistics student with one analytics internship', education: 'BS Statistics at a large state university, expected 2027', experience: ['Analytics intern at a regional retailer: weekly sales reporting in SQL'], projects: ['Public Tableau dashboard of city transit data'], skills: ['SQL', 'Tableau', 'Excel', 'Python'] },
  areas: [
    { area: 'results', winner: 'you', yours: 'used by forty account managers', theirs: 'No numbers given.', why: 'The resume states who used the work.', closes: ['a1'] },
    { area: 'projects', winner: 'rival', yours: 'There is no Projects section.', theirs: 'A public dashboard.', why: 'The rival can show work; the resume cannot.', closes: ['a2', 'a2', 'a99'] },
    { area: 'skills', winner: 'even', yours: 'SQL and Tableau', theirs: 'SQL, Tableau, Excel, Python', why: 'Both cover what most listings ask.', closes: ['a1'] },
    { area: 'projects', winner: 'you', yours: 'repeated', theirs: 'repeated', why: 'A repeat that must be dropped.', closes: [] },
  ],
  winner: 'rival',
  summary: 'The rival, narrowly. Both have one internship, but the rival can show a project.',
};
const CONSENSUS = { verdict: 'advance', statement: 'We would not interview on this resume. The internship is relevant but there is no independent work.', settled: 'The hiring manager\'s point about independent work outweighed the tidy first impression.', strengths: ['A relevant internship with a number attached.', ''], concerns: ['No project of their own.'], change: 'Add one project built alone and say what it does.' };
const VARIANTS = {
  lines: [{ id: 'a1', line: 'Tableau Desktop Specialist (certified)', readAs: '' }, { id: 'a2', line: 'Sales dashboard built from public retail data, published', readAs: '' }, { id: 'a99', line: 'never proposed', readAs: '' }],
  variants: [
    { name: 'Credential and proof', rationale: 'Both the certificate and a project.', additionIds: ['a1', 'a2'] },
    { name: 'The same again', rationale: 'A repeat that must be dropped.', additionIds: ['a2', 'a1', 'a1'] },
    { name: 'Never proposed', rationale: 'Uses ids that do not exist.', additionIds: ['a77'] },
    { name: 'Too much', rationale: 'Over the hours.', additionIds: ['a1', 'a2', 'a3'] },
  ],
};
const TAILORED = { text: ['Ada Lovelace', 'Austin, TX | [email] | [phone] | linkedin.com/in/ada', '', 'Skills', 'SQL, Tableau, Excel, Snowflake', '', 'Experience', 'Data Intern, Globex', '- Built weekly sales dashboards in SQL and Tableau, raising usage 45%.'].join('\n'), changes: ['Moved Skills above Education because the listing leads with SQL.', ''] };
const reply = (request: ModelRequest): unknown =>
  request.system.startsWith('You tailor one person') ? TAILORED
  : request.system.startsWith('You plan how a job seeker') ? VARIANTS
  // The hiring manager is won over only by a resume that shows the project.
  : request.system.startsWith('You are the hiring manager') && request.prompt.includes('Sales dashboard built') ? { ...MANAGER, verdict: 'advance', summary: 'The published dashboard shows independent work.' }
  :
  request.system.startsWith('You read one US job listing') ? LISTING_REQUIREMENTS
  : request.system.startsWith('You check a resume') ? MATCH
  : request.system.startsWith('You are a recruiter') ? RECRUITER
  : request.system.startsWith('You are the hiring manager') ? MANAGER
  : request.system.startsWith('You help a job seeker see') ? RIVAL
  : request.system.startsWith('Two people who have each read') ? CONSENSUS
  : ADDITIONS;
const step = async (input: Parameters<typeof api.runAnalysisStep>[0]) => (await api.runAnalysisStep(input)).analysis;
const sentTo = (start: string) => modelRequests.filter((r) => r.system.startsWith(start));

let server: Server;
let database: Database;
let api: Client;
let dir: string;
let resumeId = '';
const modelRequests: ModelRequest[] = [];

beforeAll(async () => {
  dir = mkdtempSync(join(tmpdir(), 'ffr-sprint8-'));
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
          return { output: reply(request), model: request.model, inputTokens: 1200, outputTokens: 400 };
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


const run = async (input: Parameters<typeof api.runRoadmapStep>[0]) => (await api.runRoadmapStep(input)).roadmap;


describe('setting up', () => {
  it('builds a roadmap and chooses a variant', async () => {
    await api.saveTarget({ title: 'Data Analyst', level: 'entry', employmentType: 'internship', arrangements: ['remote'], location: '' });
    await api.saveProfile({ resumeId, data: PROFILE });
    for (const company of ['Initech', 'Hooli', 'Vandelay']) {
      await api.addListing({ title: 'Data Analyst Intern', company, link: '', location: '', arrangement: null, text: `${BODY} ${company}.`, origin: 'pasted', sourceFileName: '' });
    }
    await api.acknowledgePrivacyNotice({ version: (await api.getPrivacyNotice({})).version });
    await api.extractRequirements({ limit: 5, skip: [] });
    await api.saveInvestmentPlan({ timeframe: { amount: 6, unit: 'months' }, hoursPerWeek: 10, skills: true, education: { certification: true, bachelors: false, masters: false, college: '' }, projects: true, workExperience: false, variants: 3 });
    for (const step of ['match', 'recruiter', 'hiring_manager', 'additions'] as const) await api.runAnalysisStep({ step });
    await api.runRoadmapStep({ step: 'variants' });
    await expect(api.completeMilestone({ additionId: 'a1', line: 'Tableau Desktop Specialist' })).rejects.toMatchObject({ code: 'roadmap_not_ready' });
    expect((await api.chooseVariant({ variantId: 'v1' })).plan!.milestones.map((m) => m.completedAt)).toEqual([null, null]);
  });
});

describe('recording progress (RR-24)', () => {
  it('turns a milestone into a real line in a new resume version, in the section it belongs to', async () => {
    const { roadmap, version } = await api.completeMilestone({ additionId: 'a1', line: '  Tableau Desktop Specialist,   2027 ' });
    expect(version).toMatchObject({ name: 'After: Tableau Desktop Specialist', milestone: 'Tableau Desktop Specialist', resumeId });
    // A real version keeps the contact details; the line is under its own heading.
    expect(version.text).toContain('ada@example.com');
    expect(version.text.endsWith('CERTIFICATIONS\n- Tableau Desktop Specialist, 2027')).toBe(true);
    expect(roadmap.plan!.milestones[0]).toMatchObject({ resumeLine: 'Tableau Desktop Specialist, 2027', versionId: version.id });
    expect(roadmap.plan!.milestones[0]!.completedAt).not.toBeNull();
    expect(roadmap.plan!.milestones[1]!.completedAt).toBeNull();
    await expect(api.completeMilestone({ additionId: 'a1', line: 'Again' })).rejects.toMatchObject({ code: 'roadmap_not_ready' });
    await expect(api.completeMilestone({ additionId: 'a9', line: 'Unknown' })).rejects.toMatchObject({ code: 'not_found' });
    await expect(api.completeMilestone({ additionId: 'a2', line: ' ' })).rejects.toMatchObject({ code: 'no_text_found' });
    // The uploaded resume and its analysis are untouched.
    expect((await api.getGapAnalysis({})).stale).toBe(false);
    expect((await api.getRoadmap({})).stale).toBe(false);
  });
});

describe('export (RR-25)', () => {
  it('writes the chosen variant and its plan as Markdown with done and planned marked', async () => {
    const plan = await api.exportRoadmap({ variantId: 'v1' });
    expect(plan.fileName).toBe('plan-credential-and-proof.md');
    expect(plan.markdown).toContain('# Credential and proof');
    expect(plan.markdown).toContain('- Tableau Desktop Specialist, 2027 (done) · Certification, 40 hours');
    expect(plan.markdown).toContain('- Sales dashboard built from public retail data, published (planned) · Project, 30 hours');
    expect(plan.markdown).toContain('## Plan');
    expect(plan.markdown).toContain('2. **Sales dashboard from public retail data** (planned) · weeks 5 to 7');
    for (const secret of ['ada@example.com', '555-0134', 'Ada']) expect(plan.markdown).not.toContain(secret);
    const other = await api.exportRoadmap({ variantId: 'v2' });
    expect(other.fileName).toBe('variant-the-single-biggest-gap.md');
    expect(other.markdown).not.toContain('## Plan');
    await expect(api.exportRoadmap({ variantId: 'v9' })).rejects.toMatchObject({ code: 'not_found' });
  });

  it('writes the top variants for a mentor, every one labelled hypothetical, with no resume or contact details (RR-34)', async () => {
    const file = await api.exportForMentor({});
    expect(file.fileName).toMatch(/^feedback-request-\d{4}-\d{2}-\d{2}\.md$/);
    expect(file.markdown).toContain('**Hypothetical.** Nothing below has been done yet.');
    expect(file.markdown).toContain('## Option 1: Credential and proof (the one I am leaning towards) (hypothetical)');
    expect(file.markdown).toContain('## Option 2: ');
    expect(file.markdown.match(/^## Option \d/gm)!.length).toBeLessThanOrEqual(3);
    // The milestone recorded complete is said to be done; the rest are planned.
    expect(file.markdown).toContain('**Tableau Desktop Specialist** (Certification, 40 hours, already done)');
    expect(file.markdown).toMatch(/\(Project, 30 hours, planned\)\n {2}Would add the line: /);
    expect(file.markdown).toContain('A model of two readers, not real people');
    for (const secret of ['ada@example.com', '555-0134', 'Ada']) expect(file.markdown).not.toContain(secret);
  });

  it('builds the next milestone on the version the last one made, and keeps what is done when the variant is chosen again', async () => {
    const { version } = await api.completeMilestone({ additionId: 'a2', line: 'Sales dashboard from public retail data (Tableau Public)' });
    expect(version.text).toContain('PROJECTS\n- Sales dashboard from public retail data (Tableau Public)');
    expect(version.text).toContain('CERTIFICATIONS\n- Tableau Desktop Specialist, 2027');
    expect((await api.chooseVariant({ variantId: 'v1' })).plan!.milestones.every((m) => m.completedAt !== null)).toBe(true);
    expect((await api.listResumeVersions({})).versions).toHaveLength(2);
  });
});

describe('tailoring to a listing (RR-45)', () => {
  it('drafts a reordered resume, puts the contact details back and lists what the original does not contain', async () => {
    const { listings } = await api.listListings({});
    const listing = listings.find((l) => l.company === 'Initech')!;
    modelRequests.length = 0;
    const draft = await api.tailorResume({ listingId: listing.id });
    expect(draft.text).toContain('Austin, TX | ada@example.com | (512) 555-0134 | linkedin.com/in/ada');
    expect(draft.changes).toEqual(['Moved Skills above Education because the listing leads with SQL.']);
    // Invented by the stub: a tool and a number the resume never had.
    expect(draft.unverified).toEqual(['Snowflake', '45%']);
    const [sent] = modelRequests;
    expect(sent!.prompt).toContain('Company: Initech');
    expect(sent!.prompt).toContain('[email]');
    for (const secret of ['ada@example.com', '555-0134']) expect(sent!.prompt).not.toContain(secret);
    // Nothing is saved until the user saves it, with their own corrections.
    expect((await api.listResumeVersions({})).versions).toHaveLength(2);
    const version = await api.saveTailoredVersion({ listingId: listing.id, name: 'For Initech', text: draft.text.replace(', Snowflake', '').replace(', raising usage 45%', '') });
    expect(version).toMatchObject({ name: 'For Initech', milestone: 'Tailored for Initech: Data Analyst Intern', resumeId });
    expect(version.text).not.toContain('Snowflake');
    await expect(api.saveTailoredVersion({ listingId: listing.id, name: 'For Initech', text: draft.text })).rejects.toMatchObject({ code: 'duplicate_name' });
    await expect(api.tailorResume({ listingId: crypto.randomUUID() })).rejects.toMatchObject({ code: 'not_found' });
  });
});

describe('keeping listings fresh (RR-13)', () => {
  it('finds the same job held twice and removes the copy on request', async () => {
    expect(await api.getListingFreshness({})).toMatchObject({ maxAgeDays: 45, old: [], duplicates: [] });
    const copy = await api.addListing({ title: 'Data Analyst  Intern', company: 'Initech, Inc.', link: 'https://example.com/jobs/1', location: '', arrangement: null, text: `${BODY} Found again through a search site, with more words.`, origin: 'pasted', sourceFileName: '' });
    const { duplicates } = await api.getListingFreshness({});
    expect(duplicates).toHaveLength(1);
    expect(duplicates[0]!.keep).toBe(copy.id);
    await expect(api.saveListingMaxAge({ maxAgeDays: 3 })).rejects.toMatchObject({ code: 'invalid_settings' });
    expect((await api.saveListingMaxAge({ maxAgeDays: 30 })).maxAgeDays).toBe(30);
    const tidy = await api.tidyListings({ duplicates: true, old: true });
    expect(tidy).toMatchObject({ removedDuplicates: 1, removedOld: 0, freshness: { duplicates: [] } });
    expect((await api.listListings({})).listings.map((l) => l.company).sort()).toEqual(['Hooli', 'Initech, Inc.', 'Vandelay']);
  });
});
