import { describe, expect, it } from 'vitest';
import type { ApplicationInput, OutcomeFilter, OutcomeNode, Stage } from '@ffr/records';
import {
  memoryApplications,
  memoryCompanies,
  memoryPositions,
  memoryResumes,
  memorySettings,
  memorySnapshotFiles,
  memoryVersions,
} from '../testing.ts';
import { addStage, logApplication, saveTrackerSettings } from './applications.ts';
import { findProvenResumes, furthestStage, getFollowUps, getOutcomeTree, outcomePath } from './outcomes.ts';
import { createVersion } from './versions.ts';

const OWNER = 'owner-1';
const ANY: OutcomeFilter = { resumeVersionId: null, companyId: null, title: '', from: null, to: null };
type Later = Exclude<Stage, 'applied'>;

/** A small job search on 24 December 2026, ghosting after 30 days. */
async function search() {
  const now = new Date(2026, 11, 24, 12);
  let n = 0;
  const resumes = memoryResumes();
  const deps = {
    versions: memoryVersions(),
    companies: memoryCompanies(),
    positions: memoryPositions(),
    applications: memoryApplications(),
    snapshotFiles: memorySnapshotFiles(),
    settings: memorySettings(),
    resumes,
    clock: () => now,
    newId: () => `00000000-0000-4000-8000-${String(++n).padStart(12, '0')}`,
  };
  await resumes.create(OWNER, { id: 'r1', fileName: 'a.pdf', kind: 'pdf', extractedText: 'Resume text that is long enough.', textConfirmedAt: now.toISOString(), createdAt: now.toISOString() }, 'x');
  const base = await createVersion(deps, OWNER, { resumeId: 'r1', name: 'Base', milestone: '' });
  const sql = await createVersion(deps, OWNER, { resumeId: 'r1', name: 'With SQL', milestone: '' });
  const log = async (company: string, title: string, appliedOn: string, versionId: string, stages: [Later, string][] = []) => {
    const input: ApplicationInput = { companyName: company, positionTitle: title, titleFamily: '', level: 'entry', employmentType: 'full_time', arrangement: 'remote', link: '', source: 'linkedin', appliedOn, resumeVersionId: versionId, notes: '' };
    const app = await logApplication(deps, OWNER, input);
    for (const [stage, occurredOn] of stages) await addStage(deps, OWNER, { applicationId: app.id, stage, occurredOn, note: '' });
    return app;
  };
  const ids = {
    offer: await log('Globex', 'Data Analyst', '2026-10-02', base.id, [['assessment', '2026-10-09'], ['interview', '2026-10-20'], ['interview', '2026-10-27'], ['offer', '2026-11-12']]),
    interviewing: await log('Globex', 'Data Analyst', '2026-11-20', sql.id, [['assessment', '2026-11-27'], ['interview', '2026-12-15']]),
    ghostedCold: await log('Initech', 'Junior Data Analyst', '2026-10-05', base.id),
    rejectedAfterTest: await log('Initech', 'Business Analyst', '2026-11-25', sql.id, [['assessment', '2026-12-01'], ['rejected', '2026-12-09']]),
    rejectedCold: await log('Hooli', 'Reporting Analyst', '2026-10-15', base.id, [['rejected', '2026-10-28']]),
    withdrew: await log('Hooli', 'Data Analyst', '2026-12-01', sql.id, [['interview', '2026-12-10'], ['withdrawn', '2026-12-19']]),
    followedUp: await log('Acme', 'Data Analyst Intern', '2026-12-08', sql.id, [['follow_up', '2026-12-22']]),
    waiting: await log('Acme', 'Business Analyst', '2026-12-12', sql.id),
    ghostedAfterTest: await log('Umbrella', 'Analytics Intern', '2026-10-10', base.id, [['assessment', '2026-10-18']]),
    fresh: await log('Wonka', 'BI Analyst', '2026-12-22', sql.id),
  };
  return { deps, base, sql, ids };
}

const shape = (node: OutcomeNode): unknown => [node.kind, node.count, ...node.children.map(shape)];
const find = (node: OutcomeNode, id: string): OutcomeNode | undefined => (node.id === id ? node : node.children.map((c) => find(c, id)).find(Boolean));

describe('the outcome tree (RR-29, spec 4.7)', () => {
  it('branches from all applications through each stage to each outcome, with counts', async () => {
    const { deps } = await search();
    const tree = await getOutcomeTree(deps, OWNER, ANY);
    expect(tree.total).toBe(10);
    expect(shape(tree.root)).toEqual([
      'applications', 10,
      ['assessment', 4,
        ['interview', 2, ['offer', 1], ['in_progress', 1]],
        ['rejected', 1],
        ['ghosted', 1]],
      ['interview', 1, ['withdrawn', 1]],
      ['in_progress', 3],
      ['rejected', 1],
      ['ghosted', 1],
    ]);
  });

  it('gives every node the applications in it, and children that add up to their parent', async () => {
    const { deps, ids } = await search();
    const { root } = await getOutcomeTree(deps, OWNER, ANY);
    const check = (node: OutcomeNode) => {
      expect(node.applicationIds).toHaveLength(node.count);
      if (node.children.length > 0) expect(node.children.reduce((n, c) => n + c.count, 0)).toBe(node.count);
      node.children.forEach(check);
    };
    check(root);
    expect(find(root, 'applications/assessment/interview/offer')!.applicationIds).toEqual([ids.offer.id]);
    expect(find(root, 'applications/in_progress')!.applicationIds.sort()).toEqual([ids.followedUp.id, ids.waiting.id, ids.fresh.id].sort());
  });

  it('totals how every application stands now', async () => {
    const { deps } = await search();
    const { totals } = await getOutcomeTree(deps, OWNER, ANY);
    expect(totals).toEqual([
      { kind: 'in_progress', count: 4 },
      { kind: 'rejected', count: 2 },
      { kind: 'ghosted', count: 2 },
      { kind: 'offer', count: 1 },
      { kind: 'withdrawn', count: 1 },
    ]);
    expect(totals.reduce((n, t) => n + t.count, 0)).toBe(10);
  });

  it('filters by resume version, company, title and date range', async () => {
    const { deps, base, ids } = await search();
    const count = async (filter: Partial<OutcomeFilter>) => (await getOutcomeTree(deps, OWNER, { ...ANY, ...filter })).root.count;
    expect(await count({ resumeVersionId: base.id })).toBe(4);
    expect(await count({ companyId: ids.offer.company.id })).toBe(2);
    expect(await count({ title: 'data analyst' })).toBe(5);
    expect(await count({ title: 'BUSINESS' })).toBe(2);
    expect(await count({ from: '2026-12-01' })).toBe(4);
    expect(await count({ from: '2026-10-01', to: '2026-10-31' })).toBe(4);
    expect(await count({ resumeVersionId: base.id, title: 'data analyst', to: '2026-10-03' })).toBe(1);
    const none = await getOutcomeTree(deps, OWNER, { ...ANY, title: 'astronaut' });
    expect(none).toMatchObject({ total: 10, root: { count: 0, children: [] }, totals: [] });
  });

  it('follows the reference flow: applications, assessment, interviews, then the result', () => {
    const at = (stage: Stage, i: number) => ({ id: null, stage, occurredOn: `2026-01-0${i}`, note: '', automatic: false });
    expect(outcomePath({ stages: [at('applied', 1)], status: 'applied' })).toEqual(['in_progress']);
    expect(outcomePath({ stages: [at('applied', 1), at('ghosted', 2)], status: 'ghosted' })).toEqual(['ghosted']);
    expect(outcomePath({ stages: [at('applied', 1), at('assessment', 2), at('interview', 3), at('interview', 4), at('rejected', 5)], status: 'rejected' })).toEqual(['assessment', 'interview', 'rejected']);
    expect(outcomePath({ stages: [at('applied', 1), at('interview', 2), at('offer', 3)], status: 'offer' })).toEqual(['interview', 'offer']);
    expect(outcomePath({ stages: [at('applied', 1), at('interview', 2), at('offer', 3), at('withdrawn', 4)], status: 'withdrawn' })).toEqual(['interview', 'offer', 'withdrawn']);
    expect(outcomePath({ stages: [at('applied', 1), at('follow_up', 2)], status: 'follow_up' })).toEqual(['in_progress']);
  });
});

describe('resumes that worked (RR-37)', () => {
  it('shows each resume used for a company, the furthest stage it reached and counts', async () => {
    const { deps, base, sql } = await search();
    const result = await findProvenResumes(deps, OWNER, ' globex ');
    expect(result).toMatchObject({ query: 'globex', matched: 2 });
    expect(result.resumes.map((r) => [r.versionId, r.applications, r.furthest, r.reached])).toEqual([
      [base.id, 1, 'offer', { assessment: 1, interview: 1, offer: 1 }],
      [sql.id, 1, 'interview', { assessment: 1, interview: 1, offer: 0 }],
    ]);
    expect(result.resumes[0]!.uses[0]).toMatchObject({ company: 'Globex', position: 'Data Analyst', furthest: 'offer', status: 'offer' });
  });

  it('searches by position title or title family', async () => {
    const { deps, sql } = await search();
    const result = await findProvenResumes(deps, OWNER, 'data analyst');
    expect(result.matched).toBe(5);
    const withSql = result.resumes.find((r) => r.versionId === sql.id)!;
    expect(withSql).toMatchObject({ applications: 3, furthest: 'interview', reached: { assessment: 1, interview: 2, offer: 0 } });
    expect(withSql.uses.map((u) => u.company)).toEqual(['Acme', 'Hooli', 'Globex']);
    expect((await findProvenResumes(deps, OWNER, 'astronaut'))).toEqual({ query: 'astronaut', matched: 0, resumes: [] });
  });

  it('covers every application when the search is empty', async () => {
    const { deps } = await search();
    const result = await findProvenResumes(deps, OWNER, '');
    expect(result.matched).toBe(10);
    expect(result.resumes.map((r) => [r.versionName, r.applications, r.furthest])).toEqual([['Base', 4, 'offer'], ['With SQL', 6, 'interview']]);
  });

  it('keeps the furthest stage even after a later rejection', () => {
    const at = (stage: Stage) => ({ id: null, stage, occurredOn: '2026-01-01', note: '', automatic: false });
    expect(furthestStage({ stages: [at('applied'), at('assessment'), at('interview'), at('rejected')] })).toBe('interview');
    expect(furthestStage({ stages: [at('applied'), at('follow_up'), at('ghosted')] })).toBe('applied');
  });
});

describe('follow-ups (RR-30)', () => {
  it('lists applications waiting at least the set number of days, longest first, and not the ghosted ones', async () => {
    const { deps, ids } = await search();
    const { followUpAfterDays, due } = await getFollowUps(deps, OWNER);
    expect(followUpAfterDays).toBe(7);
    expect(due.map((d) => [d.application.id, d.waitingSince, d.daysWaiting, d.ghostsOn])).toEqual([
      [ids.waiting.id, '2026-12-12', 12, '2027-01-11'],
      [ids.interviewing.id, '2026-12-15', 9, '2027-01-14'],
    ]);
  });

  it('drops an application from the list once the follow-up is logged', async () => {
    const { deps, ids } = await search();
    await addStage(deps, OWNER, { applicationId: ids.waiting.id, stage: 'follow_up', occurredOn: '2026-12-24', note: 'Emailed' });
    expect((await getFollowUps(deps, OWNER)).due.map((d) => d.application.id)).toEqual([ids.interviewing.id]);
  });

  it('follows the number of days the user sets, which must be fewer than the ghosting days', async () => {
    const { deps, ids } = await search();
    await saveTrackerSettings(deps, OWNER, { ghostAfterDays: 30, followUpAfterDays: 3 });
    expect((await getFollowUps(deps, OWNER)).due.map((d) => d.application.id)).toEqual([ids.waiting.id, ids.interviewing.id]);
    await saveTrackerSettings(deps, OWNER, { ghostAfterDays: 30, followUpAfterDays: 2 + 10 });
    expect((await getFollowUps(deps, OWNER)).due.map((d) => d.application.id)).toEqual([ids.waiting.id]);
    await expect(saveTrackerSettings(deps, OWNER, { ghostAfterDays: 14, followUpAfterDays: 14 })).rejects.toMatchObject({ code: 'invalid_settings' });
  });
});
