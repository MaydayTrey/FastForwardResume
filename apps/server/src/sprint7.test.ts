// Sprint 7 (the roadmap) through the real API and the real database. The model is a stub that answers each task.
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
const ALTERNATIVES = {
  alternatives: [
    { field: 'certification', name: 'Tableau Certified Data Analyst', what: 'Sit the longer Tableau exam.', effortHours: 80, prerequisites: [''], line: 'Tableau Certified Data Analyst', readAs: '', covers: ['c1', 'c1'] },
    { field: 'masters', name: 'MS in Analytics', what: 'A field the plan has switched off.', effortHours: 60, prerequisites: [], line: 'MS Analytics', readAs: '', covers: ['c1'] },
    { field: 'project', name: 'sales dashboard from public retail data', what: 'Already in the list.', effortHours: 30, prerequisites: [], line: 'Again', readAs: '', covers: ['c1'] },
    { field: 'certification', name: 'A year-long diploma', what: 'Far over the hours.', effortHours: 9000, prerequisites: [], line: 'Diploma', readAs: '', covers: ['c1'] },
  ],
  rewritten: [],
};
const QUOTE = 'Built weekly sales dashboards in SQL and Tableau used by forty account managers';
const OBJECTIONS = {
  objections: [
    { point: 'Your dashboards line says who used them but not what changed.', quote: QUOTE, kind: 'reword', ask: 'Say what the dashboards were for.', suggestion: 'Built weekly sales dashboards in SQL and Tableau that forty account managers used to plan their calls', example: 'Built dashboards that cut reporting time by 30%' },
    { point: 'The record cleaning gives no count.', quote: 'words that are not in the resume', kind: 'evidence', ask: 'How many records did you clean?', suggestion: 'must be dropped for evidence', example: 'Cleaned and joined 12,000 customer records' },
    { point: 'No project shows independent work.', quote: '', kind: 'new_work', ask: 'must be dropped', suggestion: 'must be dropped', example: 'must be dropped' },
  ],
};
// What the additions step answers once it is sent the readers' objections: one aimed at o3 as well as a requirement, one aimed at o3 alone, one at an objection that was never raised.
const AIMED = {
  additions: [
    { field: 'project', name: 'Sales dashboard from public retail data', what: 'Build and publish a dashboard, and record how many people viewed it.', effortHours: 30, prerequisites: [], answers: ['o3', 'o3', 'o77'], covers: ['g4'] },
    { field: 'project', name: 'Churn analysis write-up', what: 'Analyse a public dataset on your own and publish the findings.', effortHours: 20, prerequisites: [], answers: ['o3'], covers: [] },
    { field: 'project', name: 'Rests on nothing', what: 'Answers an objection nobody raised.', effortHours: 10, prerequisites: [], answers: ['o77'], covers: [] },
  ],
};
const AIMED_VARIANTS = { lines: [{ id: 'a1', line: 'Sales dashboard built from public retail data, viewed by [number] people', readAs: 'Sales dashboard built from public retail data, viewed by 150 people' }, { id: 'a2', line: 'Churn analysis of a public dataset, published', readAs: '' }], variants: [{ name: 'Answer the manager', rationale: 'Both projects answer the independent-work objection.', additionIds: ['a1', 'a2'] }] };
// A bare line is written once before a reading: the kept line with a blank, and the finished line the readers see.
const finishedLines = (prompt: string) => ({ lines: [...prompt.matchAll(/^(\w+) \| project \|/gm)].map((m) => ({ id: m[1]!, line: 'Sales dashboard built from public retail data, published to [number] viewers', readAs: 'Sales dashboard built from public retail data, published to 40 viewers' })) });
const reply = (request: ModelRequest): unknown =>
  request.system.startsWith('A job seeker in the United States plans pieces of work') ? finishedLines(request.prompt)
  :
  request.system.startsWith('A recruiter and a hiring manager have each read one resume') ? OBJECTIONS
  : request.system.startsWith('You plan how a job seeker') && request.prompt.includes('<objections>') ? AIMED_VARIANTS
  : request.system.startsWith('You advise a job seeker') && request.prompt.includes('<objections>') ? AIMED
  :
  request.system.startsWith('A job seeker in the United States is considering') ? ALTERNATIVES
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
  dir = mkdtempSync(join(tmpdir(), 'ffr-sprint7-'));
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

describe('before the roadmap', () => {
  it('needs the gap analysis and its additions', async () => {
    await api.saveTarget({ title: 'Data Analyst', level: 'entry', employmentType: 'internship', arrangements: ['remote'], location: '' });
    await api.saveProfile({ resumeId, data: PROFILE });
    for (const company of ['Initech', 'Hooli', 'Vandelay']) {
      await api.addListing({ title: 'Data Analyst Intern', company, link: '', location: '', arrangement: null, text: `${BODY} ${company}.`, origin: 'pasted', sourceFileName: '' });
    }
    await api.acknowledgePrivacyNotice({ version: (await api.getPrivacyNotice({})).version });
    await api.extractRequirements({ limit: 5, skip: [] });
    // 26 weeks at 10 hours: 260 hours. Degrees and work experience are off.
    await api.saveInvestmentPlan({ timeframe: { amount: 6, unit: 'months' }, hoursPerWeek: 10, skills: true, education: { certification: true, bachelors: false, masters: false, college: '' }, projects: true, workExperience: false, variants: 3 });
    expect(await api.getRoadmap({})).toMatchObject({ roadmap: null, stale: false, ready: { additions: 0, matchRun: false, listingsRead: 3, variantsWanted: 3 } });
    await expect(run({ step: 'variants' })).rejects.toMatchObject({ code: 'roadmap_not_ready' });

    for (const step of ['match', 'recruiter', 'hiring_manager', 'additions'] as const) await api.runAnalysisStep({ step });
    modelRequests.length = 0;
    const status = await api.getRoadmap({});
    // The certificate and the project fit; the 5,000-hour addition does not and is left out.
    expect(status).toMatchObject({ ready: { additions: 2, matchRun: true }, estimate: { model: 'claude-opus-5-6', capUsd: 5, requests: 7 } });
    expect(status.estimate.usd).toBeGreaterThan(0.05);
    expect(status.estimate.usd).toBeLessThan(1);
    expect(modelRequests).toHaveLength(0);
  });
});

describe('variants (RR-21)', () => {
  it('are distinct, within the hours, made only of proposed additions, and marked with the line each would add', async () => {
    const roadmap = await run({ step: 'variants' });
    expect(roadmap).toMatchObject({ title: 'Data Analyst', competition: 'typical', passMark: 0.5, budgetHours: 260, hoursPerWeek: 10, chosenId: null, plan: null });
    // The repeat, the unknown ids and the one over the hours are dropped; the app makes up the number where it honestly can.
    expect(roadmap.variants.map((v) => [v.name, v.byRule, v.additions.map((a) => a.id), v.totalHours])).toEqual([
      ['Credential and proof', false, ['a1', 'a2'], 70],
      ['The single biggest gap', true, ['a1'], 40],
    ]);
    expect(roadmap.variants[0]!.additions.map((a) => a.line)).toEqual(['Tableau Desktop Specialist (certified)', 'Sales dashboard built from public retail data, published']);
    const [sent] = sentTo('You plan how a job seeker');
    expect(sent!.prompt).toContain('a1 | certification | Tableau Desktop Specialist | 40 hours | listings ask for: Tableau Desktop Specialist');
    expect(sent!.prompt).toContain('Hours available in total: 260');
    // The resume is not sent to combine additions.
    for (const absent of ['Ada', 'Globex', 'ada@example.com']) expect(sent!.prompt).not.toContain(absent);
  });
});

describe('scoring (RR-22)', () => {
  it('scores the current resume and each variant against every listing by rule, with a range and the lift', async () => {
    const { roadmap } = await api.getRoadmap({});
    // Each listing: SQL and Tableau shown, the degree nearly, three things missing: 4 of 8 by weight, just at the mark of a half.
    expect(roadmap!.current.score).toMatchObject({ listings: 3, passes: 3, passRate: 1, coverage: 0.5 });
    const [both, cert] = roadmap!.variants;
    expect(both!.score).toMatchObject({ listings: 3, passes: 3, passRate: 1, coverage: 0.75 });
    expect(both).toMatchObject({ lift: 0, coverageLift: 0.25 });
    expect(cert!.score).toMatchObject({ passes: 3, coverage: 0.625 });
    // Three listings say little: the range is wide.
    expect(both!.score.low).toBeLessThan(0.5);
    expect(roadmap!.current.readings.map((r) => [r.lens, r.verdict])).toEqual([['recruiter', 'advance'], ['hiring_manager', 'reject']]);
  });

  it('has the two readers read each variant as if its additions were done, and ranks by the result', async () => {
    modelRequests.length = 0;
    let roadmap = await run({ step: 'read', variantId: 'v2', lens: 'hiring_manager' });
    for (const [variantId, lens] of [['v2', 'recruiter'], ['v1', 'recruiter'], ['v1', 'hiring_manager']] as const) roadmap = await run({ step: 'read', variantId, lens });
    expect(roadmap.variants.map((v) => [v.id, v.readings.map((r) => r.verdict)])).toEqual([['v1', ['advance', 'advance']], ['v2', ['advance', 'reject']]]);
    const sent = sentTo('You are the hiring manager').at(-1)!;
    // The resume has no Projects or Certifications section, so each is added under its usual heading, not as loose lines.
    expect(sent.prompt).toContain('React\n\nPROJECTS\n- Sales dashboard built from public retail data, published to 40 viewers\n\nCERTIFICATIONS\n- Tableau Desktop Specialist (certified)\n</resume>');
    expect(sent.prompt).toContain('Bar: Between 25 and 100 people applied');
    for (const secret of ['ada@example.com', '555-0134']) expect(sent.prompt).not.toContain(secret);
    // Four readings, and one small request that wrote the bare project line with figures before the first of them.
    expect(modelRequests).toHaveLength(5);
    expect(sentTo('A job seeker in the United States plans pieces of work')).toHaveLength(1);
    expect(roadmap.pool.find((a) => a.field === 'project')).toMatchObject({ line: 'Sales dashboard built from public retail data, published to [number] viewers', readAs: 'Sales dashboard built from public retail data, published to 40 viewers' });
    // The same reading again is not paid for twice.
    expect((await api.runRoadmapStep({ step: 'read', variantId: 'v1', lens: 'recruiter' })).reused).toBe(true);
    expect((await api.runRoadmapStep({ step: 'variants' })).reused).toBe(true);
    expect((await api.getRoadmap({})).roadmap!.variants[0]!.readings).toHaveLength(2);
    await expect(run({ step: 'read', variantId: 'v9', lens: 'recruiter' })).rejects.toMatchObject({ code: 'not_found' });
  });
});

describe('the plan (RR-23)', () => {
  it('lays the chosen variant out as milestones across the timeframe', async () => {
    const roadmap = await api.chooseVariant({ variantId: 'v1' });
    expect(roadmap.chosenId).toBe('v1');
    expect(roadmap.plan).toMatchObject({ weeks: 7, fitsTimeframe: true });
    expect(roadmap.plan!.milestones.map((m) => [m.name, m.hours, m.startWeek, m.endWeek])).toEqual([
      ['Tableau Desktop Specialist', 40, 1, 4],
      ['Sales dashboard from public retail data', 30, 5, 7],
    ]);
    expect(roadmap.plan!.milestones[0]!.startDate).toBe(roadmap.plan!.startDate);
    expect(roadmap.plan!.milestones[1]!.endDate).toBe(roadmap.plan!.endDate);
    expect((await api.chooseVariant({ variantId: null })).plan).toBeNull();
    await expect(api.chooseVariant({ variantId: 'v9' })).rejects.toMatchObject({ code: 'not_found' });
    // The real resume is untouched throughout.
    expect((await api.getGapAnalysis({})).stale).toBe(false);
  });

  it('goes out of date when the plan changes', async () => {
    await api.saveInvestmentPlan({ timeframe: { amount: 6, unit: 'months' }, hoursPerWeek: 5, skills: true, education: { certification: true, bachelors: false, masters: false, college: '' }, projects: true, workExperience: false, variants: 3 });
    expect((await api.getRoadmap({})).stale).toBe(true);
    await expect(run({ step: 'read', variantId: 'v1', lens: 'recruiter' })).rejects.toMatchObject({ code: 'roadmap_not_ready' });
    expect((await run({ step: 'variants' })).hoursPerWeek).toBe(5);
    expect((await api.getRoadmap({})).stale).toBe(false);
  });
});

describe('the builder', () => {
  it('previews any combination by rule at no cost, and refuses one that is already a variant', async () => {
    const { roadmap } = await api.getRoadmap({});
    expect(roadmap!.pool.map((a) => [a.id, a.alternativeTo])).toEqual([['a1', null], ['a2', null]]);
    modelRequests.length = 0;
    expect(await api.previewVariant({ additionIds: ['a2', 'a2', 'a77'] })).toMatchObject({ totalHours: 30, fitsBudget: true, score: { coverage: 0.625 }, coverageLift: 0.125 });
    const none = await api.previewVariant({ additionIds: [] });
    expect(none).toMatchObject({ totalHours: 0, coverageLift: 0 });
    // The checklist: nothing ticked covers nothing; ticking an addition moves what it answers to covered, and names it.
    expect(none.requirements.length).toBeGreaterThan(0);
    expect(none.requirements.some((r) => r.state === 'covered')).toBe(false);
    const open = none.requirements.filter((r) => r.canCover.includes('a2') && r.state !== 'have');
    expect(open.length).toBeGreaterThan(0);
    const ticked = await api.previewVariant({ additionIds: ['a2'] });
    for (const r of open) expect(ticked.requirements.find((x) => x.key === r.key)).toMatchObject({ state: 'covered', by: ['a2'] });
    expect(ticked.requirements.filter((r) => r.state === 'have')).toEqual(none.requirements.filter((r) => r.state === 'have'));
    expect(ticked.requirements.every((r) => r.listings > 0)).toBe(true);
    // Every combination of the two additions is already a variant.
    await expect(api.saveCustomVariant({ name: 'Again', additionIds: ['a2'] })).rejects.toMatchObject({ code: 'duplicate_name' });
    await expect(api.saveCustomVariant({ name: 'Same as the first', additionIds: ['a2', 'a1'] })).rejects.toMatchObject({ code: 'duplicate_name' });
    await expect(api.saveCustomVariant({ name: 'Empty', additionIds: ['a77'] })).rejects.toMatchObject({ code: 'roadmap_not_ready' });
    expect(modelRequests).toHaveLength(0);
  });

  it('adds alternatives to an addition, keeping only what the plan allows and what is new', async () => {
    const { roadmap, added } = await api.proposeAlternatives({ additionId: 'a1' });
    expect(added).toBe(1);
    expect(roadmap.pool.at(-1)).toMatchObject({ id: 'a1x1', alternativeTo: 'a1', field: 'certification', name: 'Tableau Certified Data Analyst', effortHours: 80, prerequisites: [] });
    expect(roadmap.pool.at(-1)!.evidence.map((e) => e.name)).toEqual(['Tableau Desktop Specialist']);
    const sent = sentTo('A job seeker in the United States is considering').at(-1)!;
    expect(sent.prompt).toContain('Considering: certification | Tableau Desktop Specialist | 40 hours');
    expect(sent.prompt).toContain('Allowed fields: skill, certification, project');
    for (const absent of ['Ada', 'Globex', 'ada@example.com']) expect(sent.prompt).not.toContain(absent);
    await expect(api.proposeAlternatives({ additionId: 'a77' })).rejects.toMatchObject({ code: 'not_found' });

    const saved = await api.saveCustomVariant({ name: ' ', additionIds: ['a1x1'] });
    expect(saved.variants.find((v) => v.id === 'c1')).toMatchObject({ name: 'My variant 1', custom: true, byRule: false, totalHours: 80, readings: [] });
    // 80 + 30 hours fits the 130 the plan now allows; with the first certificate as well it does not.
    expect((await api.saveCustomVariant({ name: 'The longer exam', additionIds: ['a1x1', 'a2'] })).variants.find((v) => v.id === 'c2')).toMatchObject({ totalHours: 110, custom: true });
    await expect(api.saveCustomVariant({ name: 'Too much', additionIds: ['a1x1', 'a2', 'a1'] })).rejects.toMatchObject({ code: 'invalid_settings' });
  });

  it('keeps the user\'s variants and alternatives through a rebuild, and removes only the user\'s own', async () => {
    const rebuilt = await run({ step: 'variants' });
    expect(rebuilt.pool.map((a) => a.id)).toEqual(['a1', 'a2', 'a1x1']);
    expect(rebuilt.variants.filter((v) => v.custom).map((v) => v.id).sort()).toEqual(['c1', 'c2']);
    expect((await run({ step: 'read', variantId: 'c2', lens: 'recruiter' })).variants.find((v) => v.id === 'c2')!.readings).toHaveLength(1);
    await api.chooseVariant({ variantId: 'c1' });
    const after = await api.removeCustomVariant({ variantId: 'c1' });
    expect(after).toMatchObject({ chosenId: null, plan: null });
    expect(after.variants.some((v) => v.id === 'c1')).toBe(false);
    await expect(api.removeCustomVariant({ variantId: 'v1' })).rejects.toMatchObject({ code: 'invalid_settings' });
  });
});

describe('the listings behind a score, and one listing in focus', () => {
  it('names each listing with what the resume shows of it today and with the additions done', async () => {
    const { roadmap } = await api.getRoadmap({});
    const today = await api.listingMatches({ additionIds: [] });
    expect(today.passMark).toBe(0.5);
    expect(today.listings).toHaveLength(roadmap!.current.score.listings);
    expect(today.listings.every((l) => l.before === l.after && l.title !== '' && l.company !== '')).toBe(true);
    expect(today.listings.filter((l) => l.before >= today.passMark)).toHaveLength(roadmap!.current.score.passes);
    const v = roadmap!.variants[0]!;
    const withIt = await api.listingMatches({ additionIds: v.additions.map((a) => a.id) });
    expect(withIt.listings.filter((l) => l.after >= withIt.passMark)).toHaveLength(v.score.passes);
    expect(withIt.listings.every((l) => l.after >= l.before)).toBe(true);
  });

  it('points the analysis and the roadmap at one listing, and back', async () => {
    const focus = await api.getFocus({});
    expect(focus.listingId).toBeNull();
    expect(focus.options.length).toBeGreaterThan(1);
    await expect(api.saveFocus({ listingId: '00000000-0000-4000-8000-000000000000' })).rejects.toMatchObject({ code: 'not_found' });

    const one = focus.options[0]!.id;
    expect((await api.saveFocus({ listingId: one })).listingId).toBe(one);
    const gaps = await api.getGapAnalysis({});
    expect(gaps).toMatchObject({ stale: true, ready: { listingsRead: 1 } });
    expect(await api.getRoadmap({})).toMatchObject({ stale: true, ready: { additions: 0, listingsRead: 1 } });
    await expect(run({ step: 'variants' })).rejects.toMatchObject({ code: 'roadmap_not_ready' });

    // Run against that one listing: a fresh analysis that remembers which listing it was for.
    const { analysis } = await api.runAnalysisStep({ step: 'match' });
    expect(analysis.focusListingId).toBe(one);
    expect(analysis.readings).toEqual([]);
    expect(analysis.additions).toBeNull();

    expect((await api.saveFocus({ listingId: null })).listingId).toBeNull();
    expect((await api.getGapAnalysis({})).stale).toBe(true);
  });
});

describe('the readers\' objections: fix first, aim the additions, read again', () => {
  it('sorts what the readers held against the resume, and places a fix only against words that are really there', async () => {
    for (const s of ['match', 'recruiter', 'hiring_manager'] as const) await step({ step: s, competition: 'typical' });
    modelRequests.length = 0;
    const analysis = await step({ step: 'objections' });
    const sent = sentTo('A recruiter and a hiring manager')[0]!.prompt;
    expect(sent).toContain('hiring_manager | No project shows independent work.');
    for (const secret of ['ada@example.com', '555-0134']) expect(sent).not.toContain(secret);
    expect(analysis.objections!.items.map((o) => [o.id, o.kind, o.quote, o.suggestion, o.example, o.choice])).toEqual([
      // A few quoted words are widened to the whole bullet they sit in.
      ['o1', 'reword', `${QUOTE} across three regions of the business.`, OBJECTIONS.objections[0]!.suggestion, 'Built dashboards that cut reporting time by 30%', null],
      ['o2', 'evidence', '', '', 'Cleaned and joined 12,000 customer records', null],
      ['o3', 'new_work', '', '', '', null],
    ]);
    expect(analysis.additions).toBeNull();
  });

  it('keeps the answers the person chooses, each skippable, and takes an invented example only as an example', async () => {
    let { analysis } = await api.answerObjection({ objectionId: 'o1', mode: 'suggested' });
    expect(analysis.objections!.items[0]!.choice).toEqual({ mode: 'suggested', text: OBJECTIONS.objections[0]!.suggestion });
    ({ analysis } = await api.answerObjection({ objectionId: 'o2', mode: 'example' }));
    expect(analysis.objections!.items[1]!.choice).toEqual({ mode: 'example', text: 'Cleaned and joined 12,000 customer records' });
    await expect(api.answerObjection({ objectionId: 'o3', mode: 'mine', text: 'I did a project' })).rejects.toMatchObject({ status: 422 });
    await expect(api.answerObjection({ objectionId: 'o1', mode: 'mine', text: ' ' })).rejects.toMatchObject({ status: 422 });
    await expect(api.answerObjection({ objectionId: 'o9', mode: 'skip' })).rejects.toMatchObject({ status: 404 });
    ({ analysis } = await api.answerObjection({ objectionId: 'o1', mode: 'skip' }));
    expect(analysis.objections!.items[0]!.choice).toBeNull();
    await api.answerObjection({ objectionId: 'o1', mode: 'suggested' });
  });

  it('aims the additions at the objections only new work answers, and keeps one that rests on an objection alone', async () => {
    const analysis = await step({ step: 'additions' });
    const sent = sentTo('You advise a job seeker').at(-1)!.prompt;
    // A rewording is not for the additions; a missing figure answered only by an invented example still is.
    expect(sent).toContain('<objections>\no2 | The record cleaning gives no count.\no3 | No project shows independent work.\n</objections>');
    expect(analysis.additions!.items.map((a) => [a.id, a.name, a.answers, a.evidence.length])).toEqual([
      ['a1', 'Sales dashboard from public retail data', ['No project shows independent work.'], 1],
      ['a2', 'Churn analysis write-up', ['No project shows independent work.'], 0],
    ]);
  });

  it('reads each variant as the resume would be with the fixes and the additions, and goes out of date when an answer changes', async () => {
    let roadmap = await run({ step: 'variants' });
    expect(sentTo('You plan how a job seeker').at(-1)!.prompt).toContain('<objections>\n- No project shows independent work.\n</objections>');
    expect(roadmap.fixes.map((f) => [f.mode, f.text])).toEqual([['suggested', OBJECTIONS.objections[0]!.suggestion], ['example', 'Cleaned and joined 12,000 customer records']]);
    expect(roadmap.standing).toEqual(['No project shows independent work.']);
    const variant = roadmap.variants.find((v) => v.name === 'Answer the manager')!;
    expect(variant.additions.flatMap((a) => a.answers)).toContain('No project shows independent work.');

    roadmap = await run({ step: 'read', variantId: variant.id, lens: 'hiring_manager' });
    const read = sentTo('You are the hiring manager').at(-1)!.prompt;
    // The rewording replaces the whole bullet it was about, leaving no half of the old one; the example with no line to sit under goes into Experience; the additions follow.
    expect(read).toContain('- Built weekly sales dashboards in SQL and Tableau that forty account managers used to plan their calls\n- Cleaned and joined customer records');
    expect(read).not.toContain('used by forty account managers');
    expect(read).toContain('- Cleaned and joined 12,000 customer records');
    expect(read).toContain('- Sales dashboard built from public retail data, viewed by 150 people');
    expect(read).not.toContain('[number]');
    // The line the person keeps still has its blank: the figure shown to the readers is not theirs.
    expect(variant.additions.find((a) => a.id === 'a1')).toMatchObject({ line: 'Sales dashboard built from public retail data, viewed by [number] people', readAs: 'Sales dashboard built from public retail data, viewed by 150 people' });
    expect(roadmap.variants.find((v) => v.id === variant.id)!.readings[0]).toMatchObject({ lens: 'hiring_manager', verdict: 'advance' });
    // The uploaded resume itself is untouched.
    expect((await api.getResume({})).resume!.extractedText).toContain('used by forty account managers');

    expect((await api.getRoadmap({})).stale).toBe(false);
    await api.answerObjection({ objectionId: 'o2', mode: 'skip' });
    expect((await api.getRoadmap({})).stale).toBe(true);
    roadmap = await run({ step: 'variants' });
    expect(roadmap.fixes).toHaveLength(1);
    expect(roadmap.standing).toEqual(['The record cleaning gives no count.', 'No project shows independent work.']);
    expect(roadmap.variants.find((v) => v.name === 'Answer the manager')!.readings).toEqual([]);
  });
});
