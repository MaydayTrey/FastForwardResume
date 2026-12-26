// Sprint 6 through the real API and the real database. The model is a stub that answers each task.
import { mkdtempSync, rmSync } from 'node:fs';
import { createServer } from 'node:http';
import type { Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createClient } from '@ffr/contract';
import type { Client, Profile } from '@ffr/contract';
import { ensureLocalOwner, knockoutTopic, sortKnockout } from '@ffr/core';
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
const ROLE_SUMMARY = { summary: 'Turns raw records into reports that people in the business use to decide things.', dayToDay: ['Write SQL queries to pull data', 'Build and update dashboards'], requirements: ['Often a degree in a quantitative subject, in progress for an internship', 'SQL'] };
const reply = (request: ModelRequest): unknown =>
  request.system.startsWith('You read one US job listing') ? LISTING_REQUIREMENTS
  : request.system.startsWith('You check a resume') ? MATCH
  : request.system.startsWith('You are a recruiter') ? RECRUITER
  : request.system.startsWith('You are the hiring manager') ? MANAGER
  : request.system.startsWith('You help a job seeker see') ? (request.prompt.includes('<hired') ? { ...RIVAL, typical: [RIVAL.rival.experience[0], 'A line the rival does not have'] } : RIVAL)
  : request.system.startsWith('Two people who have each read') ? CONSENSUS
  : request.system.startsWith('You explain a job to someone') ? ROLE_SUMMARY
  : ADDITIONS;
const step = async (input: Parameters<typeof api.runAnalysisStep>[0]) => (await api.runAnalysisStep(input)).analysis;
const sentTo = (start: string) => modelRequests.filter((r) => r.system.startsWith(start));

let server: Server;
let database: Database;
let api: Client;
let ownerId = '';
let dir: string;
let resumeId = '';
const modelRequests: ModelRequest[] = [];

beforeAll(async () => {
  dir = mkdtempSync(join(tmpdir(), 'ffr-sprint6-'));
  database = await openDatabase();
  const clock = () => new Date();
  const owner = await ensureLocalOwner(createOwnerRepository(database.db), clock, () => crypto.randomUUID());
  ownerId = owner.id;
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

describe('before a run', () => {
  it('says what is still needed and estimates the cost, sending nothing', async () => {
    expect(await api.getGapAnalysis({})).toMatchObject({ analysis: null, stale: false, ready: { resumeConfirmed: true, profile: false, target: false, listingsRead: 0 } });
    await expect(step({ step: 'match' })).rejects.toMatchObject({ code: 'target_missing' });
    await api.saveTarget({ title: 'Data Analyst', level: 'entry', employmentType: 'internship', arrangements: ['remote'], location: '' });
    await expect(step({ step: 'match' })).rejects.toMatchObject({ code: 'analysis_not_ready' });

    await api.saveProfile({ resumeId, data: PROFILE });
    for (const company of ['Initech', 'Hooli', 'Vandelay']) {
      await api.addListing({ title: 'Data Analyst Intern', company, link: '', location: '', arrangement: null, text: `${BODY} ${company}.`, origin: 'pasted', sourceFileName: '' });
    }
    await api.acknowledgePrivacyNotice({ version: (await api.getPrivacyNotice({})).version });
    expect(await api.extractRequirements({ limit: 5, skip: [] })).toMatchObject({ done: 3 });
    modelRequests.length = 0;

    const status = await api.getGapAnalysis({});
    expect(status).toMatchObject({ analysis: null, ready: { resumeConfirmed: true, profile: true, target: true, listingsRead: 3 }, estimate: { model: 'claude-opus-5-6' } });
    expect(status.estimate.usd).toBeGreaterThan(0.1);
    expect(status.estimate.usd).toBeLessThan(1);
    expect(modelRequests).toHaveLength(0);
  });
});

describe('RR-15 match against the benchmark', () => {
  it('gives exact, near or missing for each requirement, with the share of listings asking for it', async () => {
    await expect(step({ step: 'additions' })).rejects.toMatchObject({ code: 'analysis_not_ready' });
    const { match } = await step({ step: 'match' });
    expect(match!.sampleSize).toBe(3);
    expect(match!.matches.map((m) => [m.name, m.kind, m.coverage, m.listings, m.required, m.share])).toEqual([
      ['SQL', 'skill', 'exact', 3, 3, 1],
      ["Bachelor's degree", 'education', 'near', 3, 3, 1],
      ['Tableau', 'skill', 'exact', 3, 0, 1],
      ['1+ years experience', 'experience', 'missing', 3, 0, 1],
      ['Tableau Desktop Specialist', 'certification', 'missing', 3, 0, 1],
      // The answer left this one out, so it counts as not shown.
      ['Portfolio', 'project', 'missing', 3, 0, 1],
    ]);
    expect(match!.matches[1]).toMatchObject({ evidence: 'BS Mathematics, Aug 2023 - May 2027', note: 'Write "Bachelor of Science, expected May 2027".' });
    // Nothing is offered as evidence for a requirement that is missing.
    expect(match!.matches[3]!.evidence).toBe('');
  });

  it('lists knockout conditions apart, and does not guess at what a resume cannot show', async () => {
    const { analysis } = await api.getGapAnalysis({});
    expect(analysis!.match!.knockouts).toEqual([{ key: 'knockout|us work authorization', name: 'US work authorization', listings: 3, share: 1, status: 'unknown', note: 'A resume does not say.', topic: 'authorization', fromDetails: false }]);
    expect(analysis!.match!.matches.some((m) => m.kind === 'knockout')).toBe(false);
  });

  it('sends the resume without email or phone, and only the names of the requirements', async () => {
    const [sent] = sentTo('You check a resume');
    expect(sent!.prompt).toContain('r1 | skill | SQL | asked by 100% of listings');
    expect(sent!.prompt).toContain('k1 | knockout | US work authorization');
    expect(sent!.prompt).toContain('Data Intern, Globex');
    expect(sent!.prompt).toContain('[email]');
    expect(sent!.prompt).toContain('[phone]');
    for (const secret of ['ada@example.com', '555-0134', 'test-key', 'Initech']) expect(sent!.prompt).not.toContain(secret);
  });

  it('does not pay for the same match twice', async () => {
    const before = (await api.getGapAnalysis({})).analysis!.match!.ranAt;
    const again = await api.runAnalysisStep({ step: 'match' });
    expect(sentTo('You check a resume')).toHaveLength(1);
    // The page is told nothing was sent, and the result keeps the time it was really worked out.
    expect(again.reused).toBe(true);
    expect(again.analysis.match!.ranAt).toBe(before);
    expect(again.analysis.additions).toBe((await api.getGapAnalysis({})).analysis!.additions);
  });
});

describe('standard conditions', () => {
  it('answers work authorisation from the saved application details, without a model call', async () => {
    const sent = modelRequests.length;
    await api.saveApplicantDetails({ ...(await api.getApplicantDetails({})), authorizedToWork: 'yes' });
    expect((await api.getGapAnalysis({})).analysis!.match!.knockouts[0]).toMatchObject({ status: 'met', fromDetails: true, topic: 'authorization', note: 'You said you are authorised to work in the US.' });
    expect(modelRequests).toHaveLength(sent);
  });

  it('sorts the usual fine print by topic', () => {
    const topics = (names: string[]) => names.map(knockoutTopic);
    expect(topics(['On-Site Attendance', 'Travel', 'Willingness to Relocate'])).toEqual(['location', 'location', 'location']);
    expect(topics(['No Visa Sponsorship', 'US Citizenship', 'Background Check', 'Drug Screening'])).toEqual(['authorization', 'authorization', 'screening', 'screening']);
    expect(topics(['Reliable Vehicle', 'Acceptable Motor Vehicle Record', 'Clean Driving Record', 'Proof of Insurance', "Valid Driver's License"])).toEqual(['driving', 'driving', 'driving', 'driving', 'driving']);
    expect(topics(['Ability to Lift 50 Pounds', 'Graduation Date Window', 'Internship Date Availability', 'Minimum GPA 3.0'])).toEqual(['physical', 'dates', 'dates', 'other']);
    // Citizenship is stricter than permission to work, so it is not answered from it.
    expect(sortKnockout({ key: 'k', name: 'US Citizenship', listings: 1, share: 1, status: 'unknown', note: '', topic: 'other', fromDetails: false }, { authorizedToWork: 'yes', needsSponsorship: 'no', willingToRelocate: '', availableFrom: '', graduation: '', gpa: '', desiredPay: '' })).toMatchObject({ status: 'unknown', fromDetails: false });
  });
});

describe('RR-16 recruiter and hiring manager readings', () => {
  it('gives each an advance or reject verdict with specific reasons', async () => {
    await step({ step: 'hiring_manager' });
    const { readings } = await step({ step: 'recruiter' });
    expect(readings.map((r) => [r.lens, r.verdict, r.reasons.length])).toEqual([['recruiter', 'advance', 2], ['hiring_manager', 'reject', 1]]);
    expect(readings[0]!.reasons[0]).toEqual({ weighs: 'for', point: 'Relevant internship with numbers.', evidence: 'used by forty account managers' });
    expect(readings[1]!.summary).toContain('independent work');
    // Running one again replaces it; it does not add a third.
    expect((await step({ step: 'recruiter' })).readings).toHaveLength(2);
  });

  it('asks each as a different reader, for the target role and level', async () => {
    const recruiter = sentTo('You are a recruiter');
    const manager = sentTo('You are the hiring manager');
    expect([recruiter.length, manager.length]).toEqual([1, 1]);
    for (const sent of [recruiter[0]!, manager[0]!]) {
      expect(sent.prompt).toContain('Role: Data Analyst (entry-level, internship, United States)');
      expect(sent.prompt).toContain('Bar: Between 25 and 100 people applied');
      expect(sent.prompt).toContain('r1 | skill | SQL');
      expect(sent.prompt).not.toContain('ada@example.com');
    }
  });
});

describe('the competitiveness dial', () => {
  it('re-reads at the bar asked for, remembers it, and pays again only when it changes', async () => {
    const high = await step({ step: 'recruiter', competition: 'high' });
    expect(high.competition).toBe('high');
    expect(high.readings.map((r) => [r.lens, r.competition])).toEqual([['recruiter', 'high'], ['hiring_manager', 'typical']]);
    expect(sentTo('You are a recruiter').at(-1)!.prompt).toContain('The default here is reject');
    // With no setting given, the one last used is kept.
    await step({ step: 'hiring_manager' });
    expect(sentTo('You are the hiring manager').at(-1)!.prompt).toContain('The default here is reject');
    const sent = modelRequests.length;
    await step({ step: 'recruiter', competition: 'high' });
    expect(modelRequests).toHaveLength(sent);
    await step({ step: 'recruiter', competition: 'few' });
    expect(sentTo('You are a recruiter').at(-1)!.prompt).toContain('Fewer than 25 people applied');
    // The bar is not part of the match, so the match is not paid for again.
    await step({ step: 'match', competition: 'few' });
    expect(sentTo('You check a resume')).toHaveLength(1);
  });
});

describe('RR-20 additions worth considering', () => {
  it('gives each addition a field, effort, prerequisites and listing evidence, for enabled fields only', async () => {
    const { additions } = await step({ step: 'additions' });
    expect(additions).toMatchObject({ fields: ['skill', 'certification', 'project'], budgetHours: 260 });
    expect(additions!.items.map((a) => [a.id, a.field, a.name, a.effortHours, a.fitsBudget])).toEqual([
      ['a1', 'certification', 'Tableau Desktop Specialist', 40, true],
      ['a2', 'project', 'Sales dashboard from public retail data', 30, true],
      // Work experience and a bachelor's degree are switched off, and one rested on nothing the listings ask for.
      ['a3', 'skill', 'Year of part-time analysis work', 5000, false],
    ]);
    expect(additions!.items[0]).toMatchObject({ prerequisites: ['Basic Tableau'], evidence: [{ name: 'Tableau Desktop Specialist', kind: 'certification', listings: 3, required: 0, share: 1 }] });
    // Evidence comes from the listings, once each, never from the answer's own say-so.
    expect(additions!.items[1]!.evidence.map((e) => e.name)).toEqual(['Portfolio']);
  });

  it('sends what is missing, the profile without contact details, and the plan', async () => {
    const [sent] = sentTo('You advise a job seeker');
    expect(sent!.prompt).toContain('Allowed fields: skill, certification, project');
    expect(sent!.prompt).toContain('Budget: 260 hours in all, at 10 hours a week');
    expect(sent!.prompt).toContain("g1 | education | Bachelor's degree | asked by 100% of listings | near");
    expect(sent!.prompt).toContain('g4 | project | Portfolio');
    // What the resume already shows exactly is not a gap.
    expect(sent!.prompt).not.toMatch(/\| SQL \|/);
    for (const secret of ['Ada Lovelace', 'ada@example.com', '555-0134', 'linkedin.com/in/ada']) expect(sent!.prompt).not.toContain(secret);
  });

  it('follows the plan when a field is switched on', async () => {
    const { plan } = await api.getInvestmentPlan({});
    await api.saveInvestmentPlan({ ...plan, workExperience: true, timeframe: { amount: 10, unit: 'years' }, hoursPerWeek: 10 });
    const { additions } = await step({ step: 'additions' });
    expect(additions!.fields).toContain('work_experience');
    expect(additions!.items.map((a) => a.field)).toEqual(['certification', 'project', 'work_experience', 'skill']);
    expect(additions!.items.every((a) => a.fitsBudget)).toBe(true);
  });
});

describe('the joint verdict', () => {
  it('needs both readings at the same setting', async () => {
    // The dial test above left the recruiter at "few" and the hiring manager at "high".
    await expect(step({ step: 'consensus' })).rejects.toMatchObject({ code: 'analysis_not_ready' });
    await step({ step: 'recruiter', competition: 'typical' });
    await step({ step: 'hiring_manager', competition: 'typical' });
  });

  it('is written from the two readings and the resume, and a disagreement is settled one way', async () => {
    const { consensus } = await step({ step: 'consensus' });
    // The recruiter advanced and the hiring manager rejected, so the written verdict stands.
    expect(consensus).toMatchObject({ competition: 'typical', agreed: false, verdict: 'advance', strengths: ['A relevant internship with a number attached.'], concerns: ['No project of their own.'] });
    expect(consensus!.settled).toContain('independent work');
    const [sent] = sentTo('Two people who have each read');
    expect(sent!.prompt).toContain('<recruiter>\nVerdict: advance');
    expect(sent!.prompt).toContain('<hiring_manager>\nVerdict: reject');
    expect(sent!.prompt).toContain('- against: No project shows independent work. [There is no Projects section.]');
    expect(sent!.prompt).toContain('Bar: Between 25 and 100 people applied');
    for (const secret of ['ada@example.com', '555-0134']) expect(sent!.prompt).not.toContain(secret);
    expect((await api.runAnalysisStep({ step: 'consensus' })).reused).toBe(true);
  });

  it('is cleared when a reader reads again at another setting', async () => {
    expect((await step({ step: 'recruiter', competition: 'high' })).consensus).toBeNull();
  });
});

describe('RR-8 a plain summary of the role', () => {
  it('is written from the title, level and type alone, kept, and not shown once the target changes', async () => {
    const target = (await api.getTarget({})).target!;
    expect((await api.getRoleSummary({})).summary).toBeNull();
    const { summary } = await api.writeRoleSummary({});
    expect(summary).toMatchObject({ ...ROLE_SUMMARY, title: target.title, level: target.level, employmentType: target.employmentType });
    const sent = sentTo('You explain a job to someone').at(-1)!.prompt;
    expect(sent.split('\n')).toHaveLength(3);
    expect(sent).toContain(`Role: ${target.title}`);
    expect(sent).not.toMatch(/Ada|@|resume/i);
    expect((await api.getRoleSummary({})).summary).toMatchObject(ROLE_SUMMARY);
    // Another level is another job to describe.
    const { title, employmentType, arrangements, location } = target;
    await api.saveTarget({ title, level: target.level === 'senior' ? 'mid' : 'senior', employmentType, arrangements, location });
    expect((await api.getRoleSummary({})).summary).toBeNull();
    await api.saveTarget({ title, level: target.level, employmentType, arrangements, location });
    expect((await api.getRoleSummary({})).summary).toMatchObject(ROLE_SUMMARY);
  });
});

describe('the archetype rival', () => {
  it('invents a rival for the pool, compares area by area, and names only real additions', async () => {
    const { rival } = await step({ step: 'rival', competition: 'high' });
    expect(rival).toMatchObject({ competition: 'high', winner: 'rival', rival: { headline: 'Third-year statistics student with one analytics internship' } });
    // Each area once, in a fixed order; no additions for an area already won; unknown ids dropped.
    expect(rival!.areas.map((a) => [a.area, a.winner, a.closes])).toEqual([
      ['skills', 'even', ['Tableau Desktop Specialist']],
      ['projects', 'rival', ['Sales dashboard from public retail data']],
      ['results', 'you', []],
    ]);
    const [sent] = sentTo('You help a job seeker see');
    expect(sent!.prompt).toContain('Pool: More than 100 people applied');
    expect(sent!.prompt).toContain('a1 | certification | Tableau Desktop Specialist');
    expect(sent!.prompt).toContain('r1 | skill | SQL');
    for (const secret of ['ada@example.com', '555-0134']) expect(sent!.prompt).not.toContain(secret);
  });

  it('is reused when nothing changed and redone when the pool changes', async () => {
    expect((await api.runAnalysisStep({ step: 'rival', competition: 'high' })).reused).toBe(true);
    const few = await api.runAnalysisStep({ step: 'rival', competition: 'few' });
    expect(few.reused).toBe(false);
    expect(few.analysis.rival!.competition).toBe('few');
    expect(sentTo('You help a job seeker see').at(-1)!.prompt).toContain('Pool: Fewer than 25 people applied');
  });
});

describe('the rival as the average of people who hold the job', () => {
  it('is built from the counts once they are gathered, and marks only lines the rival really has', async () => {
    const title = (await api.getTarget({})).target!.title;
    const stats = { people: 24, dated: 24, priorRolesMedian: 2, noPriorRole: 2, priorInternship: 6, priorTitles: [], monthsBeforeMedian: 30, educationListed: 14, studyingAtStart: 2, yearsAfterStudyMedian: 1, listedNow: { certifications: 10, projects: 1, volunteering: 9, awards: 5, courses: 3, languages: 4 } };
    await createSettingsRepository(database.db).set(ownerId, 'hiredBaseline', { title, ranAt: new Date().toISOString(), returned: 25, method: 2, stats }, new Date());
    const run = await api.runAnalysisStep({ step: 'rival', competition: 'few' });
    expect(run.reused).toBe(false);
    expect(run.analysis.rival).toMatchObject({ basedOnHired: 24, typical: ['Analytics intern at a regional retailer: weekly sales reporting in SQL'] });
    const sent = sentTo('You help a job seeker see').at(-1)!.prompt;
    expect(sent).toContain('<hired people="24">');
    expect(sent).toContain('6 of 24 had held an internship');
    // The general rival can still be asked for while counts are held.
    const general = await api.runAnalysisStep({ step: 'rival', competition: 'few', rival: 'general' });
    expect(general.analysis.rival).toMatchObject({ basedOnHired: null, typical: [] });
    // Sprint 11: the people gathered for one company can be chosen as the rival outright, whatever listing is in focus.
    const atOne = { ...stats, people: 15, priorInternship: 9 };
    await createSettingsRepository(database.db).set(ownerId, 'hiredByCompany', { [`globex|${title.trim().toLowerCase()}`]: { title, company: 'Globex', ranAt: new Date().toISOString(), returned: 16, method: 2, stats: atOne } }, new Date());
    const company = await api.runAnalysisStep({ step: 'rival', competition: 'few', rivalCompany: 'Globex Inc.' });
    expect(company.analysis.rival).toMatchObject({ basedOnHired: 15, hiredCompany: 'Globex' });
    expect(sentTo('You help a job seeker see').at(-1)!.prompt).toContain('9 of 15 had held an internship');
    // A company with nothing gathered is refused before any request, and the general rival ignores the company.
    await expect(api.runAnalysisStep({ step: 'rival', competition: 'few', rivalCompany: 'Initech' })).rejects.toMatchObject({ code: 'analysis_not_ready' });
    expect((await api.runAnalysisStep({ step: 'rival', competition: 'few', rival: 'general', rivalCompany: 'Globex' })).analysis.rival).toMatchObject({ basedOnHired: null, hiredCompany: '' });
    await createSettingsRepository(database.db).set(ownerId, 'hiredBaseline', { none: true }, new Date());
    await createSettingsRepository(database.db).set(ownerId, 'hiredByCompany', {}, new Date());
  });
});

describe('a changed resume', () => {
  it('marks the analysis out of date and starts a new one', async () => {
    await api.confirmResumeText({ resumeId, text: `${RESUME}\nTableau Desktop Specialist, 2026` });
    expect(await api.getGapAnalysis({})).toMatchObject({ stale: true, analysis: { readings: [{}, {}] } });
    const fresh = await step({ step: 'recruiter' });
    expect(fresh).toMatchObject({ match: null, additions: null, rival: null, consensus: null });
    expect(fresh.readings.map((r) => r.lens)).toEqual(['recruiter']);
    expect((await api.getGapAnalysis({})).stale).toBe(false);
    await expect(step({ step: 'additions' })).rejects.toMatchObject({ code: 'analysis_not_ready' });
  });
});
