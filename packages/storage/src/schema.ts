import type { Profile, ProfileRecord, ResumeKind, Target } from '@ffr/records';
import { integer, jsonb, pgTable, primaryKey, text, timestamp, uniqueIndex, uuid } from 'drizzle-orm/pg-core';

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

// ---- The typed model-call layer (RR-49) --------------------------------------

/** One stored model result, keyed by everything that produced it. */
export const modelCalls = pgTable(
  'model_calls',
  {
    id: uuid('id').primaryKey(),
    ownerId: uuid('owner_id')
      .notNull()
      .references(() => owners.id),
    task: text('task').notNull(),
    promptVersion: integer('prompt_version').notNull(),
    schemaVersion: integer('schema_version').notNull(),
    model: text('model').notNull(),
    inputHash: text('input_hash').notNull(),
    output: jsonb('output').notNull(),
    answeredBy: text('answered_by').notNull(),
    inputTokens: integer('input_tokens').notNull(),
    outputTokens: integer('output_tokens').notNull(),
    attempts: integer('attempts').notNull(),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull(),
  },
  (t) => [
    uniqueIndex('model_calls_key').on(t.ownerId, t.task, t.promptVersion, t.schemaVersion, t.model, t.inputHash),
  ],
);

// ---- M2 Resume review --------------------------------------------------------

export const resumes = pgTable('resumes', {
  id: uuid('id').primaryKey(),
  ownerId: uuid('owner_id')
    .notNull()
    .references(() => owners.id),
  fileName: text('file_name').notNull(),
  kind: text('kind').$type<ResumeKind>().notNull(),
  /** Where the original file is kept on this machine. */
  storedAt: text('stored_at').notNull(),
  extractedText: text('extracted_text').notNull(),
  textConfirmedAt: timestamp('text_confirmed_at', { withTimezone: true }),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull(),
});

export const profiles = pgTable('profiles', {
  resumeId: uuid('resume_id')
    .primaryKey()
    .references(() => resumes.id),
  ownerId: uuid('owner_id')
    .notNull()
    .references(() => owners.id),
  data: jsonb('data').$type<Profile>().notNull(),
  origin: text('origin').$type<ProfileRecord['origin']>().notNull(),
  updatedAt: timestamp('updated_at', { withTimezone: true }).notNull(),
});

// ---- M3 Role discovery -------------------------------------------------------

/** One target per owner in this release. */
export const targets = pgTable('targets', {
  ownerId: uuid('owner_id')
    .primaryKey()
    .references(() => owners.id),
  title: text('title').notNull(),
  level: text('level').$type<Target['level']>().notNull(),
  employmentType: text('employment_type').$type<Target['employmentType']>().notNull(),
  arrangements: jsonb('arrangements').$type<Target['arrangements']>().notNull(),
  location: text('location').notNull(),
  suggestedTitles: jsonb('suggested_titles').$type<Target['suggestedTitles']>().notNull(),
  chosenTitles: jsonb('chosen_titles').$type<Target['chosenTitles']>().notNull(),
  updatedAt: timestamp('updated_at', { withTimezone: true }).notNull(),
});
