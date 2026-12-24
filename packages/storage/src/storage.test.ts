import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { getTableColumns, getTableName, is } from 'drizzle-orm';
import { PgTable } from 'drizzle-orm/pg-core';
import { afterAll, describe, expect, it } from 'vitest';
import { createOwnerRepository, createSettingsRepository, openDatabase, schema } from './index.ts';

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
    expect(await owners.findFirst()).toEqual(OWNER);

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
    expect(await createOwnerRepository(second.db).findFirst()).toEqual(OWNER);
    expect(await createSettingsRepository(second.db).get(OWNER.id, 'k')).toBe('kept');
    await second.close();
  });
});
