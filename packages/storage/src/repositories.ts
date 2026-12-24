import { and, asc, desc, eq } from 'drizzle-orm';
import type {
  ModelCallRepository,
  Owner,
  OwnerRepository,
  ProfileRepository,
  ResumeRepository,
  SettingsRepository,
  TargetRepository,
} from '@ffr/core';
import type { Resume } from '@ffr/records';
import type { Db } from './database.ts';
import { modelCalls, owners, profiles, resumes, settings, targets } from './schema.ts';

export function createOwnerRepository(db: Db): OwnerRepository {
  return {
    async findFirst(): Promise<Owner | undefined> {
      const rows = await db.select().from(owners).orderBy(asc(owners.createdAt)).limit(1);
      return rows[0];
    },
    async create(owner) {
      await db.insert(owners).values(owner);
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
        .orderBy(desc(resumes.createdAt))
        .limit(1);
      return rows[0] ? toResume(rows[0]) : undefined;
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
