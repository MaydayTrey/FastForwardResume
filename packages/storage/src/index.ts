/** The repository layer: the only place that knows about the database. */
export { openDatabase } from './database.ts';
export type { Database, Db } from './database.ts';
export { createOwnerRepository, createSettingsRepository } from './repositories.ts';
export * as schema from './schema.ts';
