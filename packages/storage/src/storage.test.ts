import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { getTableColumns, getTableName, is } from 'drizzle-orm';
import { PgTable } from 'drizzle-orm/pg-core';
import { afterAll, describe, expect, it } from 'vitest';
import {
  createModelCallRepository,
  createOwnerRepository,
  createProfileRepository,
  createResumeRepository,
  createSettingsRepository,
  createTargetRepository,
  openDatabase,
  schema,
} from './index.ts';

const NOW = new Date('2026-12-24T12:00:00.000Z');
const OWNER = { id: '11111111-1111-4111-8111-111111111111', createdAt: NOW };

const temporary: string[] = [];
afterAll(() => {
  for (const dir of temporary) rmSync(dir, { recursive: true, force: true });
});

describe('schema (RR-48)', () => {
  it('has an owner identifier on every table', () => {
    const tables = Object.values(schema).filter((value) => is(value, PgTable));
    expect(tables.length).toBeGreaterThan(1);
    for (const table of tables) {
      if (getTableName(table) === 'owners') continue;
      const owner = Object.values(getTableColumns(table)).find((column) => column.name === 'owner_id');
      expect(owner, `${getTableName(table)} needs owner_id`).toBeDefined();
      expect(owner!.notNull, `${getTableName(table)}.owner_id must be required`).toBe(true);
    }
  });
});

describe('repositories', () => {
  it('start from an empty database and round-trip owners and settings', async () => {
    const database = await openDatabase();
    const owners = createOwnerRepository(database.db);
    const settings = createSettingsRepository(database.db);

    expect(await owners.findFirst()).toBeUndefined();
    await owners.create(OWNER);
    expect(await owners.findFirst()).toMatchObject(OWNER);

    expect(await settings.get(OWNER.id, 'k')).toBeUndefined();
    await settings.set(OWNER.id, 'k', { a: 1 }, NOW);
    await settings.set(OWNER.id, 'k', { a: 2 }, NOW);
    expect(await settings.get(OWNER.id, 'k')).toEqual({ a: 2 });
    await database.close();
  });

  it('keep settings separate per owner', async () => {
    const database = await openDatabase();
    const owners = createOwnerRepository(database.db);
    const settings = createSettingsRepository(database.db);
    const other = { id: '22222222-2222-4222-8222-222222222222', createdAt: new Date(NOW.getTime() + 1000) };
    await owners.create(OWNER);
    await owners.create(other);
    await settings.set(OWNER.id, 'k', 'mine', NOW);
    expect(await settings.get(other.id, 'k')).toBeUndefined();
    expect((await owners.findFirst())?.id).toBe(OWNER.id);
    await database.close();
  });
});

describe('persistence (RR-1)', () => {
  it('keeps data on disk between runs', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'ffr-test-'));
    temporary.push(dir);

    const first = await openDatabase(join(dir, 'pg'));
    await createOwnerRepository(first.db).create(OWNER);
    await createSettingsRepository(first.db).set(OWNER.id, 'k', 'kept', NOW);
    await first.close();

    const second = await openDatabase(join(dir, 'pg'));
    expect(await createOwnerRepository(second.db).findFirst()).toMatchObject(OWNER);
    expect(await createSettingsRepository(second.db).get(OWNER.id, 'k')).toBe('kept');
    await second.close();
  });
});

describe('Sprint 1 repositories', () => {
  const RESUME = {
    id: '33333333-3333-4333-8333-333333333333',
    fileName: 'ada.pdf',
    kind: 'pdf' as const,
    extractedText: 'Ada Lovelace',
    textConfirmedAt: null,
    createdAt: NOW.toISOString(),
  };

  it('store resumes and profiles per owner', async () => {
    const database = await openDatabase();
    await createOwnerRepository(database.db).create(OWNER);
    const resumes = createResumeRepository(database.db);
    const profiles = createProfileRepository(database.db);

    await resumes.create(OWNER.id, RESUME, 'C:/data/uploads/ada.pdf');
    expect(await resumes.get(OWNER.id, RESUME.id)).toEqual(RESUME);
    expect(await resumes.latest(OWNER.id)).toEqual(RESUME);
    expect(await resumes.get('99999999-9999-4999-8999-999999999999', RESUME.id)).toBeUndefined();

    await resumes.updateText(OWNER.id, RESUME.id, 'Ada Lovelace, corrected', NOW.toISOString());
    expect(await resumes.get(OWNER.id, RESUME.id)).toMatchObject({
      extractedText: 'Ada Lovelace, corrected',
      textConfirmedAt: NOW.toISOString(),
    });

    const data = {
      contact: { name: 'Ada', email: '', phone: '', location: '', links: [] },
      summary: '',
      education: [],
      experience: [],
      projects: [],
      skills: [{ name: 'Python', category: 'Languages' }],
      certifications: [],
    };
    const record = { resumeId: RESUME.id, data, origin: 'extracted' as const, updatedAt: NOW.toISOString() };
    await profiles.save(OWNER.id, record);
    await profiles.save(OWNER.id, { ...record, origin: 'edited' });
    expect(await profiles.get(OWNER.id, RESUME.id)).toEqual({ ...record, origin: 'edited' });
    await database.close();
  });

  it('store one target per owner', async () => {
    const database = await openDatabase();
    await createOwnerRepository(database.db).create(OWNER);
    const targets = createTargetRepository(database.db);
    expect(await targets.get(OWNER.id)).toBeUndefined();
    const target = {
      title: 'Data Analyst',
      level: 'entry' as const,
      employmentType: 'internship' as const,
      arrangements: ['remote' as const],
      location: '',
      suggestedTitles: [{ title: 'Analytics Intern', description: 'd', typicalSeniority: 's', differenceFromTarget: 'x' }],
      chosenTitles: ['Analytics Intern'],
      updatedAt: NOW.toISOString(),
    };
    await targets.save(OWNER.id, target);
    await targets.save(OWNER.id, { ...target, location: 'Austin, TX' });
    expect(await targets.get(OWNER.id)).toEqual({ ...target, location: 'Austin, TX' });
    await database.close();
  });

  it('store model results keyed by task, versions, model and input', async () => {
    const database = await openDatabase();
    await createOwnerRepository(database.db).create(OWNER);
    const calls = createModelCallRepository(database.db);
    const key = { task: 't', promptVersion: 1, schemaVersion: 1, model: 'm', inputHash: 'abc' };
    const record = {
      ...key,
      id: '44444444-4444-4444-8444-444444444444',
      output: { answer: 1 },
      answeredBy: 'm',
      inputTokens: 10,
      outputTokens: 5,
      attempts: 1,
      createdAt: NOW,
    };
    expect(await calls.find(OWNER.id, key)).toBeUndefined();
    await calls.save(OWNER.id, record);
    expect(await calls.find(OWNER.id, key)).toEqual(record);
    expect(await calls.find(OWNER.id, { ...key, promptVersion: 2 })).toBeUndefined();
    expect(await calls.find(OWNER.id, { ...key, inputHash: 'other' })).toBeUndefined();
    await database.close();
  });
});
