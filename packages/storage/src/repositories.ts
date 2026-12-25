import { and, asc, count, desc, eq, inArray, lt, sql } from 'drizzle-orm';
import type {
  ApplicationRepository,
  BoardRepository,
  CatalogueRepository,
  CompanyRepository,
  KitRepository,
  StoredKit,
  ListingRepository,
  RequirementsRepository,
  ModelCallRepository,
  PositionRepository,
  ResumeVersionRepository,
  StoredApplication,
  StoredPosition,
  StoredStage,
  Owner,
  OwnerRepository,
  ProfileRepository,
  ResumeRepository,
  SettingsRepository,
  TargetRepository,
} from '@ffr/core';
import type { Board, Listing, ListingRequirements, Resume, ResumeSnapshot, ResumeVersion } from '@ffr/records';
import type { Db } from './database.ts';
import {
  applicationKits,
  applications,
  applicationSnapshots,
  applicationStages,
  boards,
  catalogueJobs,
  companies,
  listingRequirements,
  listings,
  modelCalls,
  owners,
  positions,
  profiles,
  resumes,
  resumeVersions,
  settings,
  targets,
} from './schema.ts';

export function createOwnerRepository(db: Db): OwnerRepository {
  return {
    async findFirst(): Promise<Owner | undefined> {
      const rows = await db.select().from(owners).orderBy(asc(owners.createdAt)).limit(1);
      return rows[0];
    },
    async create(owner) {
      await db.insert(owners).values({ ...owner, name: owner.name ?? '' });
    },
    async list() {
      return db.select().from(owners).orderBy(asc(owners.createdAt));
    },
    async setName(id, name) {
      await db.update(owners).set({ name }).where(eq(owners.id, id));
    },
  };
}

export function createSettingsRepository(db: Db): SettingsRepository {
  return {
    async get(ownerId, key) {
      const rows = await db
        .select({ value: settings.value })
        .from(settings)
        .where(and(eq(settings.ownerId, ownerId), eq(settings.key, key)))
        .limit(1);
      return rows[0]?.value;
    },
    async set(ownerId, key, value, at) {
      await db
        .insert(settings)
        .values({ ownerId, key, value, updatedAt: at })
        .onConflictDoUpdate({ target: [settings.ownerId, settings.key], set: { value, updatedAt: at } });
    },
  };
}

// ---- Model calls -------------------------------------------------------------

export function createModelCallRepository(db: Db): ModelCallRepository {
  return {
    async find(ownerId, key) {
      const rows = await db
        .select()
        .from(modelCalls)
        .where(
          and(
            eq(modelCalls.ownerId, ownerId),
            eq(modelCalls.task, key.task),
            eq(modelCalls.promptVersion, key.promptVersion),
            eq(modelCalls.schemaVersion, key.schemaVersion),
            eq(modelCalls.model, key.model),
            eq(modelCalls.inputHash, key.inputHash),
          ),
        )
        .limit(1);
      const row = rows[0];
      if (!row) return undefined;
      const { ownerId: _owner, ...record } = row;
      return record;
    },
    async save(ownerId, record) {
      const { id, createdAt, ...rest } = record;
      await db
        .insert(modelCalls)
        .values({ id, ownerId, createdAt, ...rest })
        .onConflictDoUpdate({
          target: [
            modelCalls.ownerId,
            modelCalls.task,
            modelCalls.promptVersion,
            modelCalls.schemaVersion,
            modelCalls.model,
            modelCalls.inputHash,
          ],
          set: {
            output: rest.output,
            answeredBy: rest.answeredBy,
            inputTokens: rest.inputTokens,
            outputTokens: rest.outputTokens,
            attempts: rest.attempts,
            createdAt,
          },
        });
    },
  };
}

// ---- Resumes and profiles ----------------------------------------------------

type ResumeRow = typeof resumes.$inferSelect;

const toResume = (row: ResumeRow): Resume => ({
  id: row.id,
  fileName: row.fileName,
  kind: row.kind,
  extractedText: row.extractedText,
  textConfirmedAt: row.textConfirmedAt ? row.textConfirmedAt.toISOString() : null,
  createdAt: row.createdAt.toISOString(),
});

export function createResumeRepository(db: Db): ResumeRepository {
  return {
    async create(ownerId, resume, storedAt) {
      await db.insert(resumes).values({
        id: resume.id,
        ownerId,
        fileName: resume.fileName,
        kind: resume.kind,
        storedAt,
        extractedText: resume.extractedText,
        textConfirmedAt: resume.textConfirmedAt ? new Date(resume.textConfirmedAt) : null,
        createdAt: new Date(resume.createdAt),
      });
    },
    async get(ownerId, id) {
      const rows = await db
        .select()
        .from(resumes)
        .where(and(eq(resumes.ownerId, ownerId), eq(resumes.id, id)))
        .limit(1);
      return rows[0] ? toResume(rows[0]) : undefined;
    },
    async latest(ownerId) {
      const rows = await db
        .select()
        .from(resumes)
        .where(eq(resumes.ownerId, ownerId))
        .orderBy(desc(sql`coalesce(${resumes.currentAt}, ${resumes.createdAt})`))
        .limit(1);
      return rows[0] ? toResume(rows[0]) : undefined;
    },
    async makeCurrent(ownerId, id, at) {
      await db.update(resumes).set({ currentAt: new Date(at) }).where(and(eq(resumes.ownerId, ownerId), eq(resumes.id, id)));
    },
    async updateText(ownerId, id, text, confirmedAt) {
      await db
        .update(resumes)
        .set({ extractedText: text, textConfirmedAt: new Date(confirmedAt) })
        .where(and(eq(resumes.ownerId, ownerId), eq(resumes.id, id)));
    },
  };
}

export function createProfileRepository(db: Db): ProfileRepository {
  return {
    async get(ownerId, resumeId) {
      const rows = await db
        .select()
        .from(profiles)
        .where(and(eq(profiles.ownerId, ownerId), eq(profiles.resumeId, resumeId)))
        .limit(1);
      const row = rows[0];
      return row
        ? { resumeId: row.resumeId, data: row.data, origin: row.origin, updatedAt: row.updatedAt.toISOString() }
        : undefined;
    },
    async save(ownerId, record) {
      const values = { data: record.data, origin: record.origin, updatedAt: new Date(record.updatedAt) };
      await db
        .insert(profiles)
        .values({ resumeId: record.resumeId, ownerId, ...values })
        .onConflictDoUpdate({ target: profiles.resumeId, set: values, setWhere: eq(profiles.ownerId, ownerId) });
    },
  };
}

// ---- Targets -----------------------------------------------------------------

export function createTargetRepository(db: Db): TargetRepository {
  return {
    async get(ownerId) {
      const rows = await db.select().from(targets).where(eq(targets.ownerId, ownerId)).limit(1);
      const row = rows[0];
      if (!row) return undefined;
      const { ownerId: _owner, updatedAt, ...rest } = row;
      return { ...rest, updatedAt: updatedAt.toISOString() };
    },
    async save(ownerId, target) {
      const { updatedAt, ...rest } = target;
      const values = { ...rest, updatedAt: new Date(updatedAt) };
      await db.insert(targets).values({ ownerId, ...values }).onConflictDoUpdate({ target: targets.ownerId, set: values });
    },
  };
}

// ---- Tracker: resume versions, companies, positions, applications -------------

type VersionRow = typeof resumeVersions.$inferSelect;

const toVersion = ({ ownerId: _owner, createdAt, updatedAt, ...rest }: VersionRow): ResumeVersion => ({
  ...rest,
  createdAt: createdAt.toISOString(),
  updatedAt: updatedAt.toISOString(),
});

export function createResumeVersionRepository(db: Db): ResumeVersionRepository {
  return {
    async create(ownerId, version) {
      const { createdAt, updatedAt, ...rest } = version;
      await db.insert(resumeVersions).values({ ...rest, ownerId, createdAt: new Date(createdAt), updatedAt: new Date(updatedAt) });
    },
    async update(ownerId, version) {
      await db
        .update(resumeVersions)
        .set({ name: version.name, milestone: version.milestone, text: version.text, updatedAt: new Date(version.updatedAt) })
        .where(and(eq(resumeVersions.ownerId, ownerId), eq(resumeVersions.id, version.id)));
    },
    async get(ownerId, id) {
      const rows = await db
        .select()
        .from(resumeVersions)
        .where(and(eq(resumeVersions.ownerId, ownerId), eq(resumeVersions.id, id)))
        .limit(1);
      return rows[0] ? toVersion(rows[0]) : undefined;
    },
    async list(ownerId) {
      const rows = await db
        .select()
        .from(resumeVersions)
        .where(eq(resumeVersions.ownerId, ownerId))
        .orderBy(desc(resumeVersions.createdAt));
      return rows.map(toVersion);
    },
    async delete(ownerId, id) {
      await db.delete(resumeVersions).where(and(eq(resumeVersions.ownerId, ownerId), eq(resumeVersions.id, id)));
    },
  };
}

export function createCompanyRepository(db: Db): CompanyRepository {
  const columns = { id: companies.id, name: companies.name, key: companies.key };
  return {
    list: (ownerId) => db.select(columns).from(companies).where(eq(companies.ownerId, ownerId)).orderBy(asc(companies.name)),
    async findByKey(ownerId, key) {
      const rows = await db
        .select(columns)
        .from(companies)
        .where(and(eq(companies.ownerId, ownerId), eq(companies.key, key)))
        .limit(1);
      return rows[0];
    },
    async create(ownerId, company, at) {
      await db.insert(companies).values({ ...company, ownerId, createdAt: new Date(at) });
    },
    async delete(ownerId, id) {
      await db.delete(companies).where(and(eq(companies.ownerId, ownerId), eq(companies.id, id)));
    },
  };
}

type PositionRow = typeof positions.$inferSelect;
const toPosition = ({ ownerId: _owner, createdAt: _created, ...rest }: PositionRow): StoredPosition => rest;

export function createPositionRepository(db: Db): PositionRepository {
  return {
    async list(ownerId) {
      return (await db.select().from(positions).where(eq(positions.ownerId, ownerId))).map(toPosition);
    },
    async findByKey(ownerId, companyId, key) {
      const rows = await db
        .select()
        .from(positions)
        .where(and(eq(positions.ownerId, ownerId), eq(positions.companyId, companyId), eq(positions.key, key)))
        .limit(1);
      return rows[0] ? toPosition(rows[0]) : undefined;
    },
    async create(ownerId, position, at) {
      await db.insert(positions).values({ ...position, ownerId, createdAt: new Date(at) });
    },
    async setTitleFamily(ownerId, id, titleFamily) {
      await db.update(positions).set({ titleFamily }).where(and(eq(positions.ownerId, ownerId), eq(positions.id, id)));
    },
    async moveToCompany(ownerId, id, companyId) {
      await db.update(positions).set({ companyId }).where(and(eq(positions.ownerId, ownerId), eq(positions.id, id)));
    },
    async delete(ownerId, id) {
      await db.delete(positions).where(and(eq(positions.ownerId, ownerId), eq(positions.id, id)));
    },
  };
}

export function createApplicationRepository(db: Db): ApplicationRepository {
  /** Loads applications with their stages and the summary of what was sent. */
  async function load(ownerId: string, id?: string): Promise<StoredApplication[]> {
    const rows = await db
      .select({
        application: applications,
        versionId: applicationSnapshots.versionId,
        versionName: applicationSnapshots.versionName,
        fileName: applicationSnapshots.fileName,
      })
      .from(applications)
      .innerJoin(applicationSnapshots, eq(applicationSnapshots.applicationId, applications.id))
      .where(id ? and(eq(applications.ownerId, ownerId), eq(applications.id, id)) : eq(applications.ownerId, ownerId));
    if (rows.length === 0) return [];
    const stageRows = await db
      .select()
      .from(applicationStages)
      .where(
        and(
          eq(applicationStages.ownerId, ownerId),
          inArray(applicationStages.applicationId, rows.map((r) => r.application.id)),
        ),
      )
      .orderBy(asc(applicationStages.occurredOn), asc(applicationStages.createdAt));
    const stages = new Map<string, StoredStage[]>();
    for (const s of stageRows) {
      const list = stages.get(s.applicationId) ?? [];
      list.push({ id: s.id, stage: s.stage, occurredOn: s.occurredOn, note: s.note, createdAt: s.createdAt.toISOString() });
      stages.set(s.applicationId, list);
    }
    return rows.map(({ application: a, versionId, versionName, fileName }) => ({
      id: a.id,
      positionId: a.positionId,
      link: a.link,
      source: a.source,
      appliedOn: a.appliedOn,
      notes: a.notes,
      createdAt: a.createdAt.toISOString(),
      resume: { versionId, versionName, fileName },
      stages: stages.get(a.id) ?? [],
    }));
  }

  const stageValues = (ownerId: string, applicationId: string, s: StoredStage) => ({
    id: s.id,
    ownerId,
    applicationId,
    stage: s.stage,
    occurredOn: s.occurredOn,
    note: s.note,
    createdAt: new Date(s.createdAt),
  });

  return {
    async create(ownerId, application, snapshot, applied) {
      await db.transaction(async (tx) => {
        await tx.insert(applications).values({ ...application, ownerId, createdAt: new Date(application.createdAt) });
        const { takenAt, ...rest } = snapshot;
        await tx.insert(applicationSnapshots).values({ ...rest, ownerId, takenAt: new Date(takenAt) });
        await tx.insert(applicationStages).values(stageValues(ownerId, application.id, applied));
      });
    },
    async update(ownerId, application) {
      const { id, ...values } = application;
      await db.transaction(async (tx) => {
        await tx.update(applications).set(values).where(and(eq(applications.ownerId, ownerId), eq(applications.id, id)));
        await tx
          .update(applicationStages)
          .set({ occurredOn: values.appliedOn })
          .where(
            and(
              eq(applicationStages.ownerId, ownerId),
              eq(applicationStages.applicationId, id),
              eq(applicationStages.stage, 'applied'),
            ),
          );
      });
    },
    get: async (ownerId, id) => (await load(ownerId, id))[0],
    list: (ownerId) => load(ownerId),
    async delete(ownerId, id) {
      // Stages and the snapshot go with it (cascade).
      await db.delete(applications).where(and(eq(applications.ownerId, ownerId), eq(applications.id, id)));
    },
    async addStage(ownerId, applicationId, stage) {
      await db.insert(applicationStages).values(stageValues(ownerId, applicationId, stage));
    },
    async removeStage(ownerId, applicationId, stageId) {
      await db
        .delete(applicationStages)
        .where(
          and(
            eq(applicationStages.ownerId, ownerId),
            eq(applicationStages.applicationId, applicationId),
            eq(applicationStages.id, stageId),
          ),
        );
    },
    async getSnapshot(ownerId, applicationId): Promise<ResumeSnapshot | undefined> {
      const rows = await db
        .select()
        .from(applicationSnapshots)
        .where(and(eq(applicationSnapshots.ownerId, ownerId), eq(applicationSnapshots.applicationId, applicationId)))
        .limit(1);
      const row = rows[0];
      if (!row) return undefined;
      const { ownerId: _owner, takenAt, ...rest } = row;
      return { ...rest, takenAt: takenAt.toISOString() };
    },
    async repoint(ownerId, fromPositionId, toPositionId) {
      await db
        .update(applications)
        .set({ positionId: toPositionId })
        .where(and(eq(applications.ownerId, ownerId), eq(applications.positionId, fromPositionId)));
    },
  };
}

// ---- Listings ------------------------------------------------------------------

type ListingRow = typeof listings.$inferSelect;
const toListing = ({ ownerId: _owner, dedupeKey: _key, addedAt, ...rest }: ListingRow): Listing => ({
  ...rest,
  addedAt: addedAt.toISOString(),
});

export function createListingRepository(db: Db): ListingRepository {
  const one = async (where: ReturnType<typeof and>) => {
    const rows = await db.select().from(listings).where(where).limit(1);
    return rows[0] ? toListing(rows[0]) : undefined;
  };
  return {
    async create(ownerId, listing, key) {
      const { addedAt, ...rest } = listing;
      await db.insert(listings).values({ ...rest, ownerId, dedupeKey: key, addedAt: new Date(addedAt) });
    },
    findByKey: (ownerId, key) => one(and(eq(listings.ownerId, ownerId), eq(listings.dedupeKey, key))),
    get: (ownerId, id) => one(and(eq(listings.ownerId, ownerId), eq(listings.id, id))),
    async list(ownerId) {
      const rows = await db.select().from(listings).where(eq(listings.ownerId, ownerId)).orderBy(desc(listings.addedAt), asc(listings.title));
      return rows.map(toListing);
    },
    async setSearch(ownerId, id, search) {
      await db.update(listings).set({ search }).where(and(eq(listings.ownerId, ownerId), eq(listings.id, id)));
    },
    async delete(ownerId, id) {
      await db.delete(listings).where(and(eq(listings.ownerId, ownerId), eq(listings.id, id)));
    },
  };
}

// ---- Boards and requirements ---------------------------------------------------

type BoardRow = typeof boards.$inferSelect;
const toBoard = ({ ownerId: _owner, addedAt, lastFetchedAt, indexedAt, ...rest }: BoardRow): Board => ({
  ...rest,
  addedAt: addedAt.toISOString(),
  lastFetchedAt: lastFetchedAt ? lastFetchedAt.toISOString() : null,
  indexedAt: indexedAt ? indexedAt.toISOString() : null,
});

export function createBoardRepository(db: Db): BoardRepository {
  return {
    async create(ownerId, board) {
      await db.insert(boards).values({
        ...board,
        ownerId,
        addedAt: new Date(board.addedAt),
        lastFetchedAt: board.lastFetchedAt ? new Date(board.lastFetchedAt) : null,
        indexedAt: board.indexedAt ? new Date(board.indexedAt) : null,
      });
    },
    async get(ownerId, id) {
      const rows = await db.select().from(boards).where(and(eq(boards.ownerId, ownerId), eq(boards.id, id))).limit(1);
      return rows[0] ? toBoard(rows[0]) : undefined;
    },
    async list(ownerId) {
      const rows = await db.select().from(boards).where(eq(boards.ownerId, ownerId)).orderBy(asc(boards.company), asc(boards.token));
      return rows.map(toBoard);
    },
    async markFetched(ownerId, id, at) {
      await db.update(boards).set({ lastFetchedAt: new Date(at) }).where(and(eq(boards.ownerId, ownerId), eq(boards.id, id)));
    },
    async markIndexed(ownerId, id, at, jobs) {
      await db.update(boards).set({ indexedAt: new Date(at), indexedJobs: jobs }).where(and(eq(boards.ownerId, ownerId), eq(boards.id, id)));
    },
    async delete(ownerId, id) {
      await db.delete(boards).where(and(eq(boards.ownerId, ownerId), eq(boards.id, id)));
    },
  };
}

export function createCatalogueRepository(db: Db): CatalogueRepository {
  const mine = (ownerId: string, boardId: string) => and(eq(catalogueJobs.ownerId, ownerId), eq(catalogueJobs.boardId, boardId));
  return {
    async save(ownerId, boardId, jobs, seenAt) {
      const at = new Date(seenAt);
      // The same job can appear twice in one page of results; one row is kept.
      const unique = [...new Map(jobs.map((job) => [job.path, job])).values()];
      for (let i = 0; i < unique.length; i += 200) {
        await db
          .insert(catalogueJobs)
          .values(unique.slice(i, i + 200).map((job) => ({ boardId, ownerId, path: job.path, title: job.title, location: job.location, postedOn: job.postedOn, firstSeenAt: new Date(job.firstSeenAt), lastSeenAt: at })))
          .onConflictDoUpdate({ target: [catalogueJobs.boardId, catalogueJobs.path], set: { lastSeenAt: at } });
      }
    },
    async list(ownerId, boardId) {
      const rows = await db.select().from(catalogueJobs).where(mine(ownerId, boardId)).orderBy(asc(catalogueJobs.path));
      return rows.map((row) => ({ path: row.path, title: row.title, location: row.location, postedOn: row.postedOn, firstSeenAt: row.firstSeenAt.toISOString() }));
    },
    async removeUnseen(ownerId, boardId, before) {
      await db.delete(catalogueJobs).where(and(mine(ownerId, boardId), lt(catalogueJobs.lastSeenAt, new Date(before))));
      const rows = await db.select({ n: count() }).from(catalogueJobs).where(mine(ownerId, boardId));
      return rows[0]?.n ?? 0;
    },
  };
}

type RequirementsRow = typeof listingRequirements.$inferSelect;
const toRequirements = ({ ownerId: _owner, extractedAt, ...rest }: RequirementsRow): ListingRequirements => ({
  ...rest,
  extractedAt: extractedAt.toISOString(),
});

export function createRequirementsRepository(db: Db): RequirementsRepository {
  return {
    async save(ownerId, record) {
      const values = { ...record, ownerId, extractedAt: new Date(record.extractedAt) };
      const { listingId: _id, ownerId: _o, ...changes } = values;
      await db.insert(listingRequirements).values(values).onConflictDoUpdate({ target: listingRequirements.listingId, set: changes });
    },
    async get(ownerId, listingId) {
      const rows = await db
        .select()
        .from(listingRequirements)
        .where(and(eq(listingRequirements.ownerId, ownerId), eq(listingRequirements.listingId, listingId)))
        .limit(1);
      return rows[0] ? toRequirements(rows[0]) : undefined;
    },
    async list(ownerId) {
      const rows = await db.select().from(listingRequirements).where(eq(listingRequirements.ownerId, ownerId));
      return rows.map(toRequirements);
    },
  };
}

const toKit = (row: typeof applicationKits.$inferSelect): StoredKit => ({
  listingId: row.listingId,
  answers: row.answers,
  answersDraftedAt: row.answersDraftedAt ? row.answersDraftedAt.toISOString() : null,
  answersEdited: row.answersEdited,
  resumeVersionId: row.resumeVersionId,
  applicationId: row.applicationId,
  updatedAt: row.updatedAt.toISOString(),
});

export function createKitRepository(db: Db): KitRepository {
  return {
    async get(ownerId, listingId) {
      const rows = await db
        .select()
        .from(applicationKits)
        .where(and(eq(applicationKits.ownerId, ownerId), eq(applicationKits.listingId, listingId)))
        .limit(1);
      return rows[0] ? toKit(rows[0]) : undefined;
    },
    async save(ownerId, kit) {
      const values = { ...kit, ownerId, answersDraftedAt: kit.answersDraftedAt ? new Date(kit.answersDraftedAt) : null, updatedAt: new Date(kit.updatedAt) };
      const { listingId: _id, ownerId: _o, ...changes } = values;
      await db.insert(applicationKits).values(values).onConflictDoUpdate({ target: applicationKits.listingId, set: changes });
    },
    async list(ownerId) {
      const rows = await db.select().from(applicationKits).where(eq(applicationKits.ownerId, ownerId));
      return rows.map(toKit);
    },
  };
}
