import {
  ApplicationEditSchema,
  ApplicationInputSchema,
  FOLLOW_UP_AFTER_DAYS_DEFAULT,
  GHOST_AFTER_DAYS_DEFAULT,
  TrackerSettingsSchema,
} from '@ffr/records';
import type {
  Application,
  ApplicationEdit,
  ApplicationInput,
  CompanySummary,
  ResumeSnapshot,
  Stage,
  StageEvent,
  TrackerSettings,
  TrackerSettingsInput,
} from '@ffr/records';
import { CoreError } from '../errors.ts';
import type { Clock, OwnerId, SettingsRepository } from '../ports.ts';
import { addDays, localDate } from './dates.ts';
import { companyKey, positionKey, titleFamily } from './naming.ts';
import type {
  ApplicationRepository,
  CompanyRepository,
  PositionRepository,
  ResumeVersionRepository,
  SnapshotFiles,
  StoredApplication,
  StoredCompany,
  StoredPosition,
  StoredStage,
} from './ports.ts';

export interface TrackerDeps {
  versions: ResumeVersionRepository;
  companies: CompanyRepository;
  positions: PositionRepository;
  applications: ApplicationRepository;
  snapshotFiles: SnapshotFiles;
  settings: SettingsRepository;
  clock: Clock;
  newId(): string;
}

// ---- Settings -----------------------------------------------------------------

const SETTINGS_KEY = 'tracker';

export async function getTrackerSettings(deps: Pick<TrackerDeps, 'settings'>, ownerId: OwnerId): Promise<TrackerSettings> {
  const stored = TrackerSettingsSchema.safeParse(await deps.settings.get(ownerId, SETTINGS_KEY));
  return stored.success
    ? stored.data
    : { ghostAfterDays: GHOST_AFTER_DAYS_DEFAULT, followUpAfterDays: FOLLOW_UP_AFTER_DAYS_DEFAULT };
}

export async function saveTrackerSettings(
  deps: Pick<TrackerDeps, 'settings' | 'clock'>,
  ownerId: OwnerId,
  input: TrackerSettingsInput,
): Promise<TrackerSettings> {
  const settings = TrackerSettingsSchema.parse(input);
  if (settings.followUpAfterDays >= settings.ghostAfterDays) {
    throw new CoreError(
      'invalid_settings',
      'The follow-up reminder must come before an application counts as ghosted. Use fewer days for the reminder.',
    );
  }
  await deps.settings.set(ownerId, SETTINGS_KEY, settings, deps.clock());
  return settings;
}

// ---- Stages (RR-28) -----------------------------------------------------------

/** Stages after which the employer still owes an answer. */
const WAITING: ReadonlySet<Stage> = new Set(['applied', 'assessment', 'interview', 'follow_up']);

const inOrder = (stages: StoredStage[]) =>
  [...stages].sort((a, b) => a.occurredOn.localeCompare(b.occurredOn) || a.createdAt.localeCompare(b.createdAt));

/**
 * The dated history of an application. If the last thing recorded still
 * awaits an answer and the set number of days has passed, a ghosted stage is
 * added. It is worked out here and never stored, so recording a later stage
 * or changing the number of days corrects it at once.
 */
export function stageHistory(stored: StoredStage[], today: string, ghostAfterDays: number): StageEvent[] {
  const history: StageEvent[] = inOrder(stored).map((s) => ({
    id: s.id,
    stage: s.stage,
    occurredOn: s.occurredOn,
    note: s.note,
    automatic: false,
  }));
  const last = history.at(-1);
  if (last && WAITING.has(last.stage)) {
    const ghostedOn = addDays(last.occurredOn, ghostAfterDays);
    if (ghostedOn <= today) {
      history.push({ id: null, stage: 'ghosted', occurredOn: ghostedOn, note: '', automatic: true });
    }
  }
  return history;
}

// ---- Reading ------------------------------------------------------------------

interface Catalogue {
  companies: Map<string, StoredCompany>;
  positions: Map<string, StoredPosition>;
}

async function catalogue(deps: Pick<TrackerDeps, 'companies' | 'positions'>, ownerId: OwnerId): Promise<Catalogue> {
  const [companies, positions] = await Promise.all([deps.companies.list(ownerId), deps.positions.list(ownerId)]);
  return {
    companies: new Map(companies.map((c) => [c.id, c])),
    positions: new Map(positions.map((p) => [p.id, p])),
  };
}

function present(stored: StoredApplication, cat: Catalogue, today: string, ghostAfterDays: number): Application {
  const position = cat.positions.get(stored.positionId);
  const company = position && cat.companies.get(position.companyId);
  if (!position || !company) throw new Error(`Application ${stored.id} has no company or position record.`);
  const stages = stageHistory(stored.stages, today, ghostAfterDays);
  const latest = stages.at(-1)!;
  const { key: _positionKey, ...positionRecord } = position;
  return {
    id: stored.id,
    company: { id: company.id, name: company.name },
    position: positionRecord,
    link: stored.link,
    source: stored.source,
    appliedOn: stored.appliedOn,
    notes: stored.notes,
    resume: stored.resume,
    stages,
    status: latest.stage,
    statusSince: latest.occurredOn,
    createdAt: stored.createdAt,
  };
}

type ReadDeps = Pick<TrackerDeps, 'applications' | 'companies' | 'positions' | 'settings' | 'clock'>;

/** Every application, most recently applied first. */
export async function listApplications(deps: ReadDeps, ownerId: OwnerId): Promise<Application[]> {
  const [stored, cat, settings] = await Promise.all([
    deps.applications.list(ownerId),
    catalogue(deps, ownerId),
    getTrackerSettings(deps, ownerId),
  ]);
  const today = localDate(deps.clock());
  return stored
    .map((a) => present(a, cat, today, settings.ghostAfterDays))
    .sort((a, b) => b.appliedOn.localeCompare(a.appliedOn) || b.createdAt.localeCompare(a.createdAt));
}

async function getApplication(deps: ReadDeps, ownerId: OwnerId, id: string): Promise<Application> {
  const stored = await deps.applications.get(ownerId, id);
  if (!stored) throw new CoreError('not_found', 'That application no longer exists.');
  const [cat, settings] = await Promise.all([catalogue(deps, ownerId), getTrackerSettings(deps, ownerId)]);
  return present(stored, cat, localDate(deps.clock()), settings.ghostAfterDays);
}

/** RR-38: the exact resume that was sent. */
export async function getSnapshot(
  deps: Pick<TrackerDeps, 'applications'>,
  ownerId: OwnerId,
  applicationId: string,
): Promise<ResumeSnapshot> {
  const snapshot = await deps.applications.getSnapshot(ownerId, applicationId);
  if (!snapshot) throw new CoreError('not_found', 'That application no longer exists.');
  return snapshot;
}

/** RR-36: applications organised by company and position. */
export async function listCompanies(
  deps: Pick<TrackerDeps, 'applications' | 'companies' | 'positions'>,
  ownerId: OwnerId,
): Promise<CompanySummary[]> {
  const [companies, positions, applications] = await Promise.all([
    deps.companies.list(ownerId),
    deps.positions.list(ownerId),
    deps.applications.list(ownerId),
  ]);
  const perPosition = new Map<string, number>();
  for (const a of applications) perPosition.set(a.positionId, (perPosition.get(a.positionId) ?? 0) + 1);
  return companies
    .map((company) => {
      const own = positions
        .filter((p) => p.companyId === company.id)
        .map(({ key: _key, ...p }) => ({ ...p, applicationCount: perPosition.get(p.id) ?? 0 }))
        .sort((a, b) => a.title.localeCompare(b.title));
      return {
        id: company.id,
        name: company.name,
        positions: own,
        applicationCount: own.reduce((sum, p) => sum + p.applicationCount, 0),
      };
    })
    .sort((a, b) => a.name.localeCompare(b.name));
}

// ---- Writing ------------------------------------------------------------------

function checkedDate(date: string, earliest: string | undefined, today: string): string {
  if (date > today) throw new CoreError('invalid_date', 'That date is in the future.');
  if (earliest !== undefined && date < earliest) {
    throw new CoreError('invalid_date', 'A stage cannot be dated before the application was sent.');
  }
  return date;
}

type Role = Pick<ApplicationInput, 'companyName' | 'positionTitle' | 'titleFamily' | 'level' | 'employmentType' | 'arrangement'>;

/** RR-36: the one company record and one position record for a role, creating either if it is new. */
async function resolvePosition(deps: TrackerDeps, ownerId: OwnerId, input: Role, at: string): Promise<StoredPosition> {
  const cKey = companyKey(input.companyName);
  if (cKey === '') throw new CoreError('invalid_name', 'Enter the company name.');
  let company = await deps.companies.findByKey(ownerId, cKey);
  if (!company) {
    company = { id: deps.newId(), name: input.companyName, key: cKey };
    await deps.companies.create(ownerId, company, at);
  }
  const role = {
    title: input.positionTitle,
    level: input.level,
    employmentType: input.employmentType,
    arrangement: input.arrangement,
  };
  const pKey = positionKey(role);
  const existing = await deps.positions.findByKey(ownerId, company.id, pKey);
  if (existing) return existing;
  const position: StoredPosition = {
    id: deps.newId(),
    companyId: company.id,
    ...role,
    titleFamily: input.titleFamily || titleFamily(input.positionTitle),
    key: pKey,
  };
  await deps.positions.create(ownerId, position, at);
  return position;
}

/** Removes a position record no application uses any more, and its company if that is left empty. */
async function pruneEmpty(deps: TrackerDeps, ownerId: OwnerId, positionId: string): Promise<void> {
  const remaining = await deps.applications.list(ownerId);
  if (remaining.some((a) => a.positionId === positionId)) return;
  const positions = await deps.positions.list(ownerId);
  const position = positions.find((p) => p.id === positionId);
  if (!position) return;
  await deps.positions.delete(ownerId, position.id);
  if (!positions.some((p) => p.id !== position.id && p.companyId === position.companyId)) {
    await deps.companies.delete(ownerId, position.companyId);
  }
}

/**
 * RR-27, RR-36, RR-38: log an application. It is linked to one company and one
 * position record, reusing existing ones, and a frozen copy of the resume
 * version's text and file is stored with it.
 */
export async function logApplication(deps: TrackerDeps, ownerId: OwnerId, rawInput: ApplicationInput): Promise<Application> {
  const input = ApplicationInputSchema.parse(rawInput);
  const now = deps.clock();
  const at = now.toISOString();
  const appliedOn = checkedDate(input.appliedOn, undefined, localDate(now));

  const version = await deps.versions.get(ownerId, input.resumeVersionId);
  if (!version) throw new CoreError('not_found', 'That resume version no longer exists. Choose another.');

  const position = await resolvePosition(deps, ownerId, input, at);

  const id = deps.newId();
  const snapshot: ResumeSnapshot = {
    applicationId: id,
    versionId: version.id,
    versionName: version.name,
    fileName: version.fileName,
    kind: version.kind,
    text: version.text,
    fileStoredAt: await deps.snapshotFiles.copy(ownerId, version.resumeId, version.fileName, id),
    takenAt: at,
  };
  await deps.applications.create(
    ownerId,
    { id, positionId: position.id, link: input.link, source: input.source, appliedOn, notes: input.notes, createdAt: at },
    snapshot,
    { id: deps.newId(), stage: 'applied', occurredOn: appliedOn, note: '', createdAt: at },
  );
  return getApplication(deps, ownerId, id);
}

/** RR-28: record that an application reached a stage on a date. */
export async function addStage(
  deps: TrackerDeps,
  ownerId: OwnerId,
  input: { applicationId: string; stage: Exclude<Stage, 'applied'>; occurredOn: string; note: string },
): Promise<Application> {
  const stored = await deps.applications.get(ownerId, input.applicationId);
  if (!stored) throw new CoreError('not_found', 'That application no longer exists.');
  const now = deps.clock();
  await deps.applications.addStage(ownerId, stored.id, {
    id: deps.newId(),
    stage: input.stage,
    occurredOn: checkedDate(input.occurredOn, stored.appliedOn, localDate(now)),
    note: input.note.trim().slice(0, 300),
    createdAt: now.toISOString(),
  });
  return getApplication(deps, ownerId, stored.id);
}

/** Take back a stage recorded by mistake. The applied stage stays for as long as the application does. */
export async function removeStage(
  deps: TrackerDeps,
  ownerId: OwnerId,
  input: { applicationId: string; stageId: string },
): Promise<Application> {
  const stored = await deps.applications.get(ownerId, input.applicationId);
  const stage = stored?.stages.find((s) => s.id === input.stageId);
  if (!stored || !stage) throw new CoreError('not_found', 'That stage no longer exists.');
  if (stage.stage === 'applied') {
    throw new CoreError('invalid_stage', 'The applied stage cannot be removed. Delete the application instead.');
  }
  await deps.applications.removeStage(ownerId, stored.id, stage.id);
  return getApplication(deps, ownerId, stored.id);
}

/** Delete an application logged by mistake, with its snapshot. Empty position and company records go with it. */
export async function deleteApplication(deps: TrackerDeps, ownerId: OwnerId, applicationId: string): Promise<void> {
  const stored = await deps.applications.get(ownerId, applicationId);
  if (!stored) throw new CoreError('not_found', 'That application no longer exists.');
  await deps.applications.delete(ownerId, stored.id);
  await deps.snapshotFiles.remove(ownerId, stored.id, stored.resume.fileName);
  await pruneEmpty(deps, ownerId, stored.positionId);
}

/**
 * Correct the details of a logged application. It moves to the matching
 * company and position records, and records left empty are removed. A title
 * family given here applies to the position, so to every application for it.
 * The resume sent cannot be changed (RR-38).
 */
export async function updateApplication(deps: TrackerDeps, ownerId: OwnerId, rawInput: ApplicationEdit): Promise<Application> {
  const input = ApplicationEditSchema.parse(rawInput);
  const stored = await deps.applications.get(ownerId, input.applicationId);
  if (!stored) throw new CoreError('not_found', 'That application no longer exists.');
  const now = deps.clock();
  const appliedOn = checkedDate(input.appliedOn, undefined, localDate(now));
  const firstLater = inOrder(stored.stages.filter((s) => s.stage !== 'applied'))[0];
  if (firstLater && appliedOn > firstLater.occurredOn) {
    throw new CoreError('invalid_date', 'The applied date cannot be later than a stage already recorded. Remove or re-date that stage first.');
  }
  const position = await resolvePosition(deps, ownerId, input, now.toISOString());
  if (input.titleFamily !== '' && input.titleFamily !== position.titleFamily) {
    await deps.positions.setTitleFamily(ownerId, position.id, input.titleFamily);
  }
  await deps.applications.update(ownerId, {
    id: stored.id,
    positionId: position.id,
    link: input.link,
    source: input.source,
    appliedOn,
    notes: input.notes,
  });
  if (position.id !== stored.positionId) await pruneEmpty(deps, ownerId, stored.positionId);
  return getApplication(deps, ownerId, stored.id);
}

/**
 * RR-36: merge one company record into another, for names the automatic
 * matching cannot know are the same (a rebrand, a subsidiary). Positions that
 * match are combined; the rest move across.
 */
export async function mergeCompanies(
  deps: Pick<TrackerDeps, 'applications' | 'companies' | 'positions'>,
  ownerId: OwnerId,
  input: { fromId: string; intoId: string },
): Promise<CompanySummary[]> {
  if (input.fromId === input.intoId) throw new CoreError('invalid_merge', 'Choose two different companies.');
  const companies = await deps.companies.list(ownerId);
  if (!companies.some((c) => c.id === input.fromId) || !companies.some((c) => c.id === input.intoId)) {
    throw new CoreError('not_found', 'One of those companies no longer exists.');
  }
  const positions = await deps.positions.list(ownerId);
  const kept = new Map(positions.filter((p) => p.companyId === input.intoId).map((p) => [p.key, p]));
  for (const position of positions.filter((p) => p.companyId === input.fromId)) {
    const twin = kept.get(position.key);
    if (twin) {
      await deps.applications.repoint(ownerId, position.id, twin.id);
      await deps.positions.delete(ownerId, position.id);
    } else {
      await deps.positions.moveToCompany(ownerId, position.id, input.intoId);
    }
  }
  await deps.companies.delete(ownerId, input.fromId);
  return listCompanies(deps, ownerId);
}
