import { fileURLToPath } from 'node:url';
import { PGlite } from '@electric-sql/pglite';
import { drizzle } from 'drizzle-orm/pglite';
import { migrate } from 'drizzle-orm/pglite/migrator';
import * as schema from './schema.ts';

const MIGRATIONS = fileURLToPath(new URL('../migrations', import.meta.url));

export type Db = ReturnType<typeof drizzle<typeof schema>>;

export interface Database {
  db: Db;
  close(): Promise<void>;
}

/**
 * Opens embedded Postgres and brings the schema up to date.
 * Pass a folder to persist there; pass nothing for an in-memory database (tests).
 */
export async function openDatabase(directory?: string): Promise<Database> {
  const client = new PGlite(directory);
  const db = drizzle({ client, schema });
  await migrate(db, { migrationsFolder: MIGRATIONS });
  return { db, close: () => client.close() };
}
