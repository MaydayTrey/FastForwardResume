import { OutcomeFilterSchema } from '@ffr/records';
import type {
  Application,
  FollowUps,
  FurthestStage,
  OutcomeFilter,
  OutcomeKind,
  OutcomeNode,
  OutcomeTree,
  ProvenResume,
  ProvenResumes,
  Stage,
} from '@ffr/records';
import type { OwnerId } from '../ports.ts';
import { getTrackerSettings, listApplications } from './applications.ts';
import type { TrackerDeps } from './applications.ts';
import { addDays, daysBetween, localDate } from './dates.ts';

type ReadDeps = Pick<TrackerDeps, 'applications' | 'companies' | 'positions' | 'settings' | 'clock'>;

// ---- The outcome tree (RR-29, spec 4.7) -----------------------------------------

/** Stages that count as getting further. A follow-up is the user's own action, not progress. */
const PROGRESS = ['assessment', 'interview', 'offer'] as const;
const isProgress = (stage: Stage): stage is (typeof PROGRESS)[number] => (PROGRESS as readonly Stage[]).includes(stage);

/** Top to bottom within a column: further stages first, then how applications stand. */
const ORDER: OutcomeKind[] = ['applications', 'assessment', 'interview', 'offer', 'in_progress', 'withdrawn', 'rejected', 'ghosted'];

/**
 * The route one application took through the tree, after the root: each
 * further stage it reached, in the order first reached, then how it stands
 * now. Several interviews are one "interview" step. An offer that still
 * stands ends the path.
 */
export function outcomePath(application: Pick<Application, 'stages' | 'status'>): OutcomeKind[] {
  const path: OutcomeKind[] = [];
  for (const { stage } of application.stages) {
    if (isProgress(stage) && !path.includes(stage)) path.push(stage);
  }
  const { status } = application;
  if (status === 'rejected' || status === 'ghosted' || status === 'withdrawn') path.push(status);
  else if (status !== 'offer') path.push('in_progress');
  return path;
}

export function matchesFilter(application: Application, filter: OutcomeFilter): boolean {
  const title = filter.title.toLowerCase();
  return (
    (filter.resumeVersionId === null || application.resume.versionId === filter.resumeVersionId) &&
    (filter.companyId === null || application.company.id === filter.companyId) &&
    (title === '' ||
      application.position.title.toLowerCase().includes(title) ||
      application.position.titleFamily.toLowerCase().includes(title)) &&
    (filter.from === null || application.appliedOn >= filter.from) &&
    (filter.to === null || application.appliedOn <= filter.to)
  );
}

/** Builds the tree: all applications at the root, branching by the route each one took. */
export function buildOutcomeTree(applications: Application[]): Pick<OutcomeTree, 'root' | 'totals'> {
  const root: OutcomeNode = { id: 'applications', kind: 'applications', count: 0, applicationIds: [], children: [] };
  const ends = new Map<OutcomeKind, number>();
  for (const application of applications) {
    const path = outcomePath(application);
    let node = root;
    node.count += 1;
    node.applicationIds.push(application.id);
    for (const kind of path) {
      let child = node.children.find((c) => c.kind === kind);
      if (!child) {
        child = { id: `${node.id}/${kind}`, kind, count: 0, applicationIds: [], children: [] };
        node.children.push(child);
      }
      child.count += 1;
      child.applicationIds.push(application.id);
      node = child;
    }
    ends.set(node.kind, (ends.get(node.kind) ?? 0) + 1);
  }
  const sort = (node: OutcomeNode) => {
    node.children.sort((a, b) => ORDER.indexOf(a.kind) - ORDER.indexOf(b.kind));
    node.children.forEach(sort);
  };
  sort(root);
  const totals = [...ends.entries()]
    .map(([kind, count]) => ({ kind, count }))
    .sort((a, b) => b.count - a.count || ORDER.indexOf(a.kind) - ORDER.indexOf(b.kind));
  return { root, totals };
}

export async function getOutcomeTree(deps: ReadDeps, ownerId: OwnerId, rawFilter: OutcomeFilter): Promise<OutcomeTree> {
  const filter = OutcomeFilterSchema.parse(rawFilter);
  const all = await listApplications(deps, ownerId);
  return { total: all.length, ...buildOutcomeTree(all.filter((a) => matchesFilter(a, filter))) };
}

// ---- Resumes that worked (RR-37) -------------------------------------------------

const RANK: FurthestStage[] = ['applied', 'assessment', 'interview', 'offer'];

/** The furthest stage an application reached, whatever happened afterwards. */
export function furthestStage(application: Pick<Application, 'stages'>): FurthestStage {
  let best = 0;
  for (const { stage } of application.stages) {
    if (isProgress(stage)) best = Math.max(best, RANK.indexOf(stage));
  }
  return RANK[best]!;
}

/**
 * Search by company or position: for the applications that match, each resume
 * version used, the furthest stage it reached and how often it reached each.
 * An empty search covers every application.
 */
export async function findProvenResumes(deps: ReadDeps, ownerId: OwnerId, rawQuery: string): Promise<ProvenResumes> {
  const query = rawQuery.trim().slice(0, 160);
  const needle = query.toLowerCase();
  const matched = (await listApplications(deps, ownerId)).filter(
    (a) =>
      needle === '' ||
      a.company.name.toLowerCase().includes(needle) ||
      a.position.title.toLowerCase().includes(needle) ||
      a.position.titleFamily.toLowerCase().includes(needle),
  );
  const byVersion = new Map<string, ProvenResume>();
  // Most recent first, so a renamed version shows the name it was last sent under.
  for (const a of matched) {
    const furthest = furthestStage(a);
    const rank = RANK.indexOf(furthest);
    const entry = byVersion.get(a.resume.versionId) ?? {
      versionId: a.resume.versionId,
      versionName: a.resume.versionName,
      applications: 0,
      furthest: 'applied' as FurthestStage,
      reached: { assessment: 0, interview: 0, offer: 0 },
      uses: [],
    };
    entry.applications += 1;
    if (rank > RANK.indexOf(entry.furthest)) entry.furthest = furthest;
    // Reaching a stage counts every stage actually recorded, so an interview without an assessment is not an assessment.
    for (const stage of PROGRESS) if (a.stages.some((s) => s.stage === stage)) entry.reached[stage] += 1;
    entry.uses.push({
      applicationId: a.id,
      company: a.company.name,
      position: a.position.title,
      appliedOn: a.appliedOn,
      furthest,
      status: a.status,
    });
    byVersion.set(a.resume.versionId, entry);
  }
  const resumes = [...byVersion.values()].sort(
    (a, b) =>
      RANK.indexOf(b.furthest) - RANK.indexOf(a.furthest) ||
      b.reached.offer - a.reached.offer ||
      b.reached.interview - a.reached.interview ||
      b.reached.assessment - a.reached.assessment ||
      b.applications - a.applications ||
      a.versionName.localeCompare(b.versionName),
  );
  return { query, matched: matched.length, resumes };
}

// ---- Follow-ups (RR-30) -----------------------------------------------------------

const WAITING: ReadonlySet<Stage> = new Set(['applied', 'assessment', 'interview', 'follow_up']);

/**
 * Applications still waiting on an answer for at least the set number of
 * days and not yet counted as ghosted, longest wait first. Recording a
 * follow-up restarts the wait.
 */
export async function getFollowUps(deps: ReadDeps, ownerId: OwnerId): Promise<FollowUps> {
  const [applications, settings] = await Promise.all([listApplications(deps, ownerId), getTrackerSettings(deps, ownerId)]);
  const today = localDate(deps.clock());
  const due = applications
    .filter((a) => WAITING.has(a.status))
    .map((application) => ({
      application,
      waitingSince: application.statusSince,
      daysWaiting: daysBetween(application.statusSince, today),
      ghostsOn: addDays(application.statusSince, settings.ghostAfterDays),
    }))
    .filter((item) => item.daysWaiting >= settings.followUpAfterDays)
    .sort((a, b) => b.daysWaiting - a.daysWaiting);
  return { followUpAfterDays: settings.followUpAfterDays, due };
}
