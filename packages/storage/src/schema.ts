import { jsonb, pgTable, primaryKey, text, timestamp, uuid } from 'drizzle-orm/pg-core';

/**
 * Rule: every table carries owner_id from day one (spec 5.4), so multi-user
 * support is an addition and not a migration. `owners` is the one exception:
 * its id is the owner identifier. A test enforces this.
 */

export const owners = pgTable('owners', {
  id: uuid('id').primaryKey(),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull(),
});

export const settings = pgTable(
  'settings',
  {
    ownerId: uuid('owner_id')
      .notNull()
      .references(() => owners.id),
    key: text('key').notNull(),
    value: jsonb('value').notNull(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull(),
  },
  (t) => [primaryKey({ columns: [t.ownerId, t.key] })],
);
