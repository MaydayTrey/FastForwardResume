import { describe, expect, it } from 'vitest';
import type { ApplicationInput } from '@ffr/records';
import {
  memoryApplications,
  memoryCompanies,
  memoryPositions,
  memoryResumes,
  memorySettings,
  memorySnapshotFiles,
  memoryVersions,
} from '../testing.ts';
import {
  addStage,
  deleteApplication,
  getSnapshot,
  listApplications,
  listCompanies,
  logApplication,
  mergeCompanies,
  removeStage,
  saveTrackerSettings,
  updateApplication,
  stageHistory,
} from './applications.ts';
import { addDays, localDate } from './dates.ts';
import { companyKey, titleFamily } from './naming.ts';
import { createVersion, listVersions, updateVersion } from './versions.ts';

const OWNER = 'owner-1';
const TEXT = 'Ada Lovelace\nEducation: BSc Mathematics\nSkills: Python, SQL';

async function setup(today = '2026-12-24') {
  const [y, m, d] = today.split('-').map(Number) as [number, number, number];
  let now = new Date(y, m - 1, d, 12);
  let n = 0;
  const resumes = memoryResumes();
  const snapshotFiles = memorySnapshotFiles();
  const deps = {
    versions: memoryVersions(),
    companies: memoryCompanies(),
    positions: memoryPositions(),
    applications: memoryApplications(),
    snapshotFiles,
    settings: memorySettings(),
    resumes,
    clock: () => now,
    newId: () => `00000000-0000-4000-8000-${String(++n).padStart(12, '0')}`,
  };
  await resumes.create(
    OWNER,
    { id: 'r1', fileName: 'ada.pdf', kind: 'pdf', extractedText: TEXT, textConfirmedAt: now.toISOString(), createdAt: now.toISOString() },
    'memory/ada.pdf',
  );
  const version = await createVersion(deps, OWNER, { resumeId: 'r1', name: 'Base resume', milestone: '' });
  const input = (over: Partial<ApplicationInput> = {}): ApplicationInput => ({
    companyName: 'Acme',
    positionTitle: 'Data Analyst Intern',
    titleFamily: '',
    level: 'entry',
    employmentType: 'internship',
    arrangement: 'remote',
    link: 'https://example.com/jobs/1',
    source: 'company_site',
    appliedOn: '2026-12-01',
    resumeVersionId: version.id,
    notes: '',
    ...over,
  });
  return { deps, version, input, snapshotFiles, setToday: (date: string) => { const [a, b, c] = date.split('-').map(Number) as [number, number, number]; now = new Date(a, b - 1, c, 12); } };
}

describe('naming', () => {
  it.each([
    ['Google', 'google'],
    ['Google LLC', 'google'],
    ['google, inc.', 'google'],
    ['The Walt Disney Company', 'walt disney'],
    ['AT&T', 'at and t'],
    ['Café Nero Ltd.', 'cafe nero'],
    ['The Company', 'company'],
  ])('matches %s as %s', (name, key) => expect(companyKey(name)).toBe(key));

  it.each([
    ['Data Analyst Intern', 'Data Analyst'],
    ['Junior Data Analyst II (Remote)', 'Data Analyst'],
    ['Software Engineer Intern - Summer 2027', 'Software Engineer'],
    ['Sr. Product Manager, Payments', 'Product Manager'],
    ['Intern', 'Intern'],
  ])('puts %s in the %s family', (title, family) => expect(titleFamily(title)).toBe(family));
});

describe('dates', () => {
  it('adds days across months and years', () => {
    expect(addDays('2026-12-15', 30)).toBe('2027-01-14');
    expect(addDays('2028-02-28', 1)).toBe('2028-02-29');
    expect(localDate(new Date(2026, 0, 5, 23, 59))).toBe('2026-01-05');
  });
});

describe('resume versions (RR-26)', () => {
  it('creates a named version tied to its source file', async () => {
    const { deps, version } = await setup();
    expect(version).toMatchObject({ name: 'Base resume', resumeId: 'r1', fileName: 'ada.pdf', text: TEXT });
    expect(await listVersions(deps, OWNER)).toHaveLength(1);
  });

  it('refuses a duplicate or empty name, and an unconfirmed resume', async () => {
    const { deps } = await setup();
    await expect(createVersion(deps, OWNER, { resumeId: 'r1', name: ' base RESUME ', milestone: '' })).rejects.toMatchObject({ code: 'duplicate_name' });
    await expect(createVersion(deps, OWNER, { resumeId: 'r1', name: '  ', milestone: '' })).rejects.toMatchObject({ code: 'invalid_name' });
    await deps.resumes.create(OWNER, { id: 'r2', fileName: 'b.txt', kind: 'text', extractedText: TEXT, textConfirmedAt: null, createdAt: deps.clock().toISOString() }, 'x');
    await expect(createVersion(deps, OWNER, { resumeId: 'r2', name: 'Second', milestone: '' })).rejects.toMatchObject({ code: 'text_not_confirmed' });
    await expect(createVersion(deps, OWNER, { resumeId: 'nope', name: 'Third', milestone: '' })).rejects.toMatchObject({ code: 'not_found' });
  });

  it('renames a version and corrects its text', async () => {
    const { deps, version } = await setup();
    const updated = await updateVersion(deps, OWNER, { id: version.id, name: 'Base resume', milestone: 'After SQL certificate', text: TEXT + '\nTableau' });
    expect(updated).toMatchObject({ name: 'Base resume', milestone: 'After SQL certificate' });
    expect(updated.text).toContain('Tableau');
    await expect(updateVersion(deps, OWNER, { id: version.id, name: 'x', milestone: '', text: 'short' })).rejects.toMatchObject({ code: 'no_text_found' });
  });
});

describe('logging an application (RR-27, RR-36, RR-38)', () => {
  it('records company, position, link, date, source and the resume used', async () => {
    const { deps, input, version } = await setup();
    const app = await logApplication(deps, OWNER, input());
    expect(app).toMatchObject({
      company: { name: 'Acme' },
      position: { title: 'Data Analyst Intern', titleFamily: 'Data Analyst', level: 'entry', employmentType: 'internship', arrangement: 'remote' },
      link: 'https://example.com/jobs/1',
      source: 'company_site',
      appliedOn: '2026-12-01',
      resume: { versionId: version.id, versionName: 'Base resume', fileName: 'ada.pdf' },
      status: 'applied',
      statusSince: '2026-12-01',
    });
    expect(app.stages).toEqual([{ id: expect.any(String), stage: 'applied', occurredOn: '2026-12-01', note: '', automatic: false }]);
  });

  it('reuses one company record for different spellings and one position record for the same job', async () => {
    const { deps, input } = await setup();
    const a = await logApplication(deps, OWNER, input({ companyName: 'Acme' }));
    const b = await logApplication(deps, OWNER, input({ companyName: 'ACME, Inc.' }));
    const c = await logApplication(deps, OWNER, input({ companyName: 'acme llc', positionTitle: 'Business Analyst', employmentType: 'full_time' }));
    expect(b.company.id).toBe(a.company.id);
    expect(b.position.id).toBe(a.position.id);
    expect(c.company.id).toBe(a.company.id);
    expect(c.position.id).not.toBe(a.position.id);
    const companies = await listCompanies(deps, OWNER);
    expect(companies).toHaveLength(1);
    expect(companies[0]).toMatchObject({ name: 'Acme', applicationCount: 3 });
    expect(companies[0]!.positions.map((p) => [p.title, p.applicationCount])).toEqual([['Business Analyst', 1], ['Data Analyst Intern', 2]]);
  });

  it('keeps the title family the user gives', async () => {
    const { deps, input } = await setup();
    const app = await logApplication(deps, OWNER, input({ titleFamily: 'Analytics' }));
    expect(app.position.titleFamily).toBe('Analytics');
  });

  it('refuses a future date, an unknown version and an unsafe link', async () => {
    const { deps, input } = await setup();
    await expect(logApplication(deps, OWNER, input({ appliedOn: '2026-12-25' }))).rejects.toMatchObject({ code: 'invalid_date' });
    await expect(logApplication(deps, OWNER, input({ resumeVersionId: '00000000-0000-4000-8000-999999999999' }))).rejects.toMatchObject({ code: 'not_found' });
    await expect(logApplication(deps, OWNER, input({ link: 'javascript:alert(1)' }))).rejects.toThrow();
    expect(await listApplications(deps, OWNER)).toHaveLength(0);
  });

  it('keeps the exact resume sent when the version is edited later', async () => {
    const { deps, input, version, snapshotFiles } = await setup();
    const app = await logApplication(deps, OWNER, input());
    await updateVersion(deps, OWNER, { id: version.id, name: 'Renamed', milestone: '', text: 'Completely different resume text now.' });
    const snapshot = await getSnapshot(deps, OWNER, app.id);
    expect(snapshot).toMatchObject({ versionName: 'Base resume', fileName: 'ada.pdf', kind: 'pdf', text: TEXT });
    expect(snapshotFiles.kept.has(snapshot.fileStoredAt)).toBe(true);
    expect((await listApplications(deps, OWNER))[0]!.resume.versionName).toBe('Base resume');
    // A new application takes the edited text.
    const later = await logApplication(deps, OWNER, input({ companyName: 'Globex' }));
    expect((await getSnapshot(deps, OWNER, later.id)).text).toBe('Completely different resume text now.');
  });
});

describe('stages (RR-28)', () => {
  it('records each stage with its date, in date order', async () => {
    const { deps, input } = await setup();
    const app = await logApplication(deps, OWNER, input());
    await addStage(deps, OWNER, { applicationId: app.id, stage: 'interview', occurredOn: '2026-12-15', note: 'Panel' });
    const updated = await addStage(deps, OWNER, { applicationId: app.id, stage: 'assessment', occurredOn: '2026-12-08', note: '' });
    expect(updated.stages.map((s) => [s.stage, s.occurredOn])).toEqual([['applied', '2026-12-01'], ['assessment', '2026-12-08'], ['interview', '2026-12-15']]);
    expect(updated).toMatchObject({ status: 'interview', statusSince: '2026-12-15' });
  });

  it('accepts every stage after applied', async () => {
    const { deps, input } = await setup();
    const app = await logApplication(deps, OWNER, input());
    for (const stage of ['assessment', 'interview', 'follow_up', 'offer', 'rejected', 'ghosted', 'withdrawn'] as const) {
      const updated = await addStage(deps, OWNER, { applicationId: app.id, stage, occurredOn: '2026-12-10', note: '' });
      expect(updated.status).toBe(stage);
    }
  });

  it('refuses a stage dated before applying or in the future', async () => {
    const { deps, input } = await setup();
    const app = await logApplication(deps, OWNER, input());
    await expect(addStage(deps, OWNER, { applicationId: app.id, stage: 'interview', occurredOn: '2026-11-30', note: '' })).rejects.toMatchObject({ code: 'invalid_date' });
    await expect(addStage(deps, OWNER, { applicationId: app.id, stage: 'interview', occurredOn: '2026-12-25', note: '' })).rejects.toMatchObject({ code: 'invalid_date' });
  });

  it('removes a stage added by mistake but never the applied stage', async () => {
    const { deps, input } = await setup();
    const app = await logApplication(deps, OWNER, input());
    const withReject = await addStage(deps, OWNER, { applicationId: app.id, stage: 'rejected', occurredOn: '2026-12-05', note: '' });
    const back = await removeStage(deps, OWNER, { applicationId: app.id, stageId: withReject.stages[1]!.id! });
    expect(back.status).toBe('applied');
    await expect(removeStage(deps, OWNER, { applicationId: app.id, stageId: app.stages[0]!.id! })).rejects.toMatchObject({ code: 'invalid_stage' });
  });

  it('marks an unanswered application ghosted after the set number of days', async () => {
    const { deps, input, setToday } = await setup('2026-12-24');
    const app = await logApplication(deps, OWNER, input({ appliedOn: '2026-11-24' }));
    expect(app).toMatchObject({ status: 'ghosted', statusSince: '2026-12-24' });
    expect(app.stages.at(-1)).toEqual({ id: null, stage: 'ghosted', occurredOn: '2026-12-24', note: '', automatic: true });

    const fresh = await logApplication(deps, OWNER, input({ companyName: 'Globex', appliedOn: '2026-11-25' }));
    expect(fresh.status).toBe('applied');
    setToday('2026-12-25');
    expect((await listApplications(deps, OWNER)).map((a) => a.status)).toEqual(['ghosted', 'ghosted']);
  });

  it('stops counting an application as ghosted once a later stage is recorded', async () => {
    const { deps, input } = await setup();
    const app = await logApplication(deps, OWNER, input({ appliedOn: '2026-11-01' }));
    expect(app.status).toBe('ghosted');
    const replied = await addStage(deps, OWNER, { applicationId: app.id, stage: 'interview', occurredOn: '2026-12-20', note: '' });
    expect(replied.status).toBe('interview');
    expect(replied.stages.some((s) => s.automatic)).toBe(false);
  });

  it('follows the number of days the user sets', async () => {
    const { deps, input } = await setup();
    const app = await logApplication(deps, OWNER, input({ appliedOn: '2026-12-10' }));
    expect(app.status).toBe('applied');
    await saveTrackerSettings(deps, OWNER, { ghostAfterDays: 14 });
    expect((await listApplications(deps, OWNER))[0]).toMatchObject({ status: 'ghosted', statusSince: '2026-12-24' });
    await expect(saveTrackerSettings(deps, OWNER, { ghostAfterDays: 3 })).rejects.toThrow();
  });

  it('never ghosts an application that has ended, and ghosts a silent interview', () => {
    const at = (stage: 'applied' | 'rejected' | 'offer' | 'withdrawn' | 'interview', occurredOn: string, i: number) => ({ id: `s${i}`, stage, occurredOn, note: '', createdAt: `2026-01-0${i}T00:00:00.000Z` });
    for (const end of ['rejected', 'offer', 'withdrawn'] as const) {
      expect(stageHistory([at('applied', '2026-01-01', 1), at(end, '2026-01-05', 2)], '2026-12-24', 30).at(-1)!.stage).toBe(end);
    }
    const silent = stageHistory([at('applied', '2026-01-01', 1), at('interview', '2026-01-10', 2)], '2026-12-24', 30);
    expect(silent.at(-1)).toMatchObject({ stage: 'ghosted', occurredOn: '2026-02-09', automatic: true });
  });
});

describe('organising and correcting (RR-36)', () => {
  it('merges two company records, combining matching positions', async () => {
    const { deps, input } = await setup();
    const a = await logApplication(deps, OWNER, input({ companyName: 'Facebook' }));
    const b = await logApplication(deps, OWNER, input({ companyName: 'Meta' }));
    const c = await logApplication(deps, OWNER, input({ companyName: 'Facebook', positionTitle: 'Product Analyst' }));
    const companies = await mergeCompanies(deps, OWNER, { fromId: a.company.id, intoId: b.company.id });
    expect(companies).toHaveLength(1);
    expect(companies[0]).toMatchObject({ name: 'Meta', applicationCount: 3 });
    expect(companies[0]!.positions.map((p) => [p.title, p.applicationCount])).toEqual([['Data Analyst Intern', 2], ['Product Analyst', 1]]);
    const apps = await listApplications(deps, OWNER);
    expect(apps.every((x) => x.company.name === 'Meta')).toBe(true);
    expect(apps.find((x) => x.id === a.id)!.position.id).toBe(b.position.id);
    expect(apps.find((x) => x.id === c.id)!.position.companyId).toBe(b.company.id);
    await expect(mergeCompanies(deps, OWNER, { fromId: b.company.id, intoId: b.company.id })).rejects.toMatchObject({ code: 'invalid_merge' });
    await expect(mergeCompanies(deps, OWNER, { fromId: a.company.id, intoId: b.company.id })).rejects.toMatchObject({ code: 'not_found' });
  });

  it('deletes an application with its snapshot and any records left empty', async () => {
    const { deps, input, snapshotFiles } = await setup();
    const a = await logApplication(deps, OWNER, input());
    const b = await logApplication(deps, OWNER, input({ positionTitle: 'Business Analyst' }));
    await deleteApplication(deps, OWNER, a.id);
    expect((await listCompanies(deps, OWNER))[0]!.positions.map((p) => p.title)).toEqual(['Business Analyst']);
    await expect(getSnapshot(deps, OWNER, a.id)).rejects.toMatchObject({ code: 'not_found' });
    expect(snapshotFiles.kept.size).toBe(1);
    await deleteApplication(deps, OWNER, b.id);
    expect(await listCompanies(deps, OWNER)).toEqual([]);
    expect(snapshotFiles.kept.size).toBe(0);
  });

  it('corrects the details of a logged application and moves it between records', async () => {
    const { deps, input } = await setup();
    const a = await logApplication(deps, OWNER, input({ companyName: 'Acmee', positionTitle: 'Data Analist Intern' }));
    await logApplication(deps, OWNER, input({ companyName: 'Acme' }));
    await addStage(deps, OWNER, { applicationId: a.id, stage: 'interview', occurredOn: '2026-12-10', note: '' });
    const { resumeVersionId: _version, ...fields } = input();
    const fixed = await updateApplication(deps, OWNER, { ...fields, applicationId: a.id, appliedOn: '2026-12-03', source: 'referral', link: '', notes: 'Fixed typo', titleFamily: 'Analytics' });
    expect(fixed).toMatchObject({ company: { name: 'Acme' }, position: { title: 'Data Analyst Intern', titleFamily: 'Analytics' }, appliedOn: '2026-12-03', source: 'referral', notes: 'Fixed typo', status: 'interview' });
    expect(fixed.stages.map((s) => [s.stage, s.occurredOn])).toEqual([['applied', '2026-12-03'], ['interview', '2026-12-10']]);
    expect(fixed.resume).toEqual(a.resume);
    // The misspelt company and position are gone; both applications share one position.
    const companies = await listCompanies(deps, OWNER);
    expect(companies.map((c) => [c.name, c.applicationCount, c.positions.length])).toEqual([['Acme', 2, 1]]);
    await expect(updateApplication(deps, OWNER, { ...fields, applicationId: a.id, appliedOn: '2026-12-11' })).rejects.toMatchObject({ code: 'invalid_date' });
    await expect(updateApplication(deps, 'someone-else', { ...fields, applicationId: a.id })).rejects.toMatchObject({ code: 'not_found' });
  });

  it('keeps each owner apart', async () => {
    const { deps, input } = await setup();
    const app = await logApplication(deps, OWNER, input());
    expect(await listApplications(deps, 'someone-else')).toEqual([]);
    await expect(getSnapshot(deps, 'someone-else', app.id)).rejects.toMatchObject({ code: 'not_found' });
    await expect(addStage(deps, 'someone-else', { applicationId: app.id, stage: 'offer', occurredOn: '2026-12-02', note: '' })).rejects.toMatchObject({ code: 'not_found' });
  });
});
