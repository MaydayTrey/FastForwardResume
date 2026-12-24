import { and, asc, eq } from 'drizzle-orm';
import type { Owner, OwnerRepository, SettingsRepository } from '@ffr/core';
import type { Db } from './database.ts';
import { owners, settings } from './schema.ts';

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
