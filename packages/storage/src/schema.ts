import type { ApplicationSource, Board, KitAnswer, Listing, ListingRequirements, Position, Profile, ProfileRecord, ResumeKind, Stage, Target } from '@ffr/records';
import { boolean, date, integer, jsonb, pgTable, primaryKey, text, timestamp, uniqueIndex, uuid } from 'drizzle-orm/pg-core';

/**
 * Rule: every table carries owner_id from day one (spec 5.4), so multi-user
 * support is an addition and not a migration. `owners` is the one exception:
 * its id is the owner identifier. A test enforces this.
 */

export const owners = pgTable('owners', {
  id: uuid('id').primaryKey(),
  name: text('name').notNull().default(''),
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
  /** Set when the user goes back to an earlier resume: the current resume is the one uploaded or chosen last. */
  currentAt: timestamp('current_at', { withTimezone: true }),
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

// ---- M7 Apply and track ------------------------------------------------------

/** A named, editable copy of a real resume (RR-26). */
export const resumeVersions = pgTable('resume_versions', {
  id: uuid('id').primaryKey(),
  ownerId: uuid('owner_id')
    .notNull()
    .references(() => owners.id),
  name: text('name').notNull(),
  resumeId: uuid('resume_id')
    .notNull()
    .references(() => resumes.id),
  fileName: text('file_name').notNull(),
  kind: text('kind').$type<ResumeKind>().notNull(),
  text: text('text').notNull(),
  milestone: text('milestone').notNull(),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull(),
  updatedAt: timestamp('updated_at', { withTimezone: true }).notNull(),
});

/** One record per company; `key` is the normalised name duplicates are matched on (RR-36). */
export const companies = pgTable(
  'companies',
  {
    id: uuid('id').primaryKey(),
    ownerId: uuid('owner_id')
      .notNull()
      .references(() => owners.id),
    name: text('name').notNull(),
    key: text('key').notNull(),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull(),
  },
  (t) => [uniqueIndex('companies_key').on(t.ownerId, t.key)],
);

export const positions = pgTable(
  'positions',
  {
    id: uuid('id').primaryKey(),
    ownerId: uuid('owner_id')
      .notNull()
      .references(() => owners.id),
    companyId: uuid('company_id')
      .notNull()
      .references(() => companies.id),
    title: text('title').notNull(),
    titleFamily: text('title_family').notNull(),
    level: text('level').$type<Position['level']>().notNull(),
    employmentType: text('employment_type').$type<Position['employmentType']>().notNull(),
    arrangement: text('arrangement').$type<Position['arrangement']>().notNull(),
    key: text('key').notNull(),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull(),
  },
  (t) => [uniqueIndex('positions_key').on(t.ownerId, t.companyId, t.key)],
);

export const applications = pgTable('applications', {
  id: uuid('id').primaryKey(),
  ownerId: uuid('owner_id')
    .notNull()
    .references(() => owners.id),
  positionId: uuid('position_id')
    .notNull()
    .references(() => positions.id),
  link: text('link').notNull(),
  source: text('source').$type<ApplicationSource>().notNull(),
  appliedOn: date('applied_on', { mode: 'string' }).notNull(),
  notes: text('notes').notNull(),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull(),
});

/** The dated stages the user recorded (RR-28). Automatic ghosting is worked out, not stored. */
export const applicationStages = pgTable('application_stages', {
  id: uuid('id').primaryKey(),
  ownerId: uuid('owner_id')
    .notNull()
    .references(() => owners.id),
  applicationId: uuid('application_id')
    .notNull()
    .references(() => applications.id, { onDelete: 'cascade' }),
  stage: text('stage').$type<Stage>().notNull(),
  occurredOn: date('occurred_on', { mode: 'string' }).notNull(),
  note: text('note').notNull(),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull(),
});

/** The exact resume sent with an application (RR-38). Written once, never updated. */
export const applicationSnapshots = pgTable('application_snapshots', {
  applicationId: uuid('application_id')
    .primaryKey()
    .references(() => applications.id, { onDelete: 'cascade' }),
  ownerId: uuid('owner_id')
    .notNull()
    .references(() => owners.id),
  versionId: uuid('version_id').notNull(),
  versionName: text('version_name').notNull(),
  fileName: text('file_name').notNull(),
  kind: text('kind').$type<ResumeKind>().notNull(),
  text: text('text').notNull(),
  fileStoredAt: text('file_stored_at').notNull(),
  takenAt: timestamp('taken_at', { withTimezone: true }).notNull(),
});

// ---- M1 Listing intake -------------------------------------------------------

/** Job listings the user added by pasting, saving or importing (RR-9). */
export const listings = pgTable(
  'listings',
  {
    id: uuid('id').primaryKey(),
    ownerId: uuid('owner_id')
      .notNull()
      .references(() => owners.id),
    title: text('title').notNull(),
    company: text('company').notNull(),
    link: text('link').notNull(),
    location: text('location').notNull(),
    arrangement: text('arrangement').$type<Listing['arrangement']>(),
    text: text('text').notNull(),
    origin: text('origin').$type<Listing['origin']>().notNull(),
    sourceFileName: text('source_file_name').notNull(),
    /** What duplicates are matched on: the link, or company, title and opening text. */
    source: text('source').$type<Listing['source']>().notNull().default('user'),
    applyLink: text('apply_link').notNull().default(''),
    postedOn: date('posted_on'),
    level: text('level').$type<Listing['level']>(),
    employmentType: text('employment_type').$type<Listing['employmentType']>(),
    dedupeKey: text('dedupe_key').notNull(),
    addedAt: timestamp('added_at', { withTimezone: true }).notNull(),
    /** The target role it was collected for; empty when not known. */
    search: text('search').notNull().default(''),
  },
  (t) => [uniqueIndex('listings_key').on(t.ownerId, t.dedupeKey)],
);

/** Employer job boards the user asked the app to read (RR-10). */
export const boards = pgTable(
  'boards',
  {
    id: uuid('id').primaryKey(),
    ownerId: uuid('owner_id')
      .notNull()
      .references(() => owners.id),
    source: text('source').$type<Board['source']>().notNull(),
    token: text('token').notNull(),
    company: text('company').notNull(),
    addedAt: timestamp('added_at', { withTimezone: true }).notNull(),
    lastFetchedAt: timestamp('last_fetched_at', { withTimezone: true }),
    indexedAt: timestamp('indexed_at', { withTimezone: true }),
    indexedJobs: integer('indexed_jobs').notNull().default(0),
  },
  (t) => [uniqueIndex('boards_token').on(t.ownerId, t.source, t.token)],
);

/** Every job seen at a company, so a new title is matched without asking the company again. Removed with the company. */
export const catalogueJobs = pgTable(
  'catalogue_jobs',
  {
    boardId: uuid('board_id')
      .notNull()
      .references(() => boards.id, { onDelete: 'cascade' }),
    ownerId: uuid('owner_id')
      .notNull()
      .references(() => owners.id),
    path: text('path').notNull(),
    title: text('title').notNull(),
    location: text('location').notNull(),
    postedOn: date('posted_on'),
    firstSeenAt: timestamp('first_seen_at', { withTimezone: true }).notNull(),
    lastSeenAt: timestamp('last_seen_at', { withTimezone: true }).notNull(),
  },
  (t) => [primaryKey({ columns: [t.boardId, t.path] })],
);

/** The requirements read from a listing, once (RR-11). Removed with the listing. */
export const listingRequirements = pgTable('listing_requirements', {
  listingId: uuid('listing_id')
    .primaryKey()
    .references(() => listings.id, { onDelete: 'cascade' }),
  ownerId: uuid('owner_id')
    .notNull()
    .references(() => owners.id),
  requirements: jsonb('requirements').$type<ListingRequirements['requirements']>().notNull(),
  minYearsExperience: integer('min_years_experience'),
  extractedAt: timestamp('extracted_at', { withTimezone: true }).notNull(),
});

/** The application kit for a listing (RR-41, RR-42). Removed with the listing. */
export const applicationKits = pgTable('application_kits', {
  listingId: uuid('listing_id')
    .primaryKey()
    .references(() => listings.id, { onDelete: 'cascade' }),
  ownerId: uuid('owner_id')
    .notNull()
    .references(() => owners.id),
  answers: jsonb('answers').$type<KitAnswer[]>().notNull(),
  answersDraftedAt: timestamp('answers_drafted_at', { withTimezone: true }),
  answersEdited: boolean('answers_edited').notNull(),
  resumeVersionId: uuid('resume_version_id').references(() => resumeVersions.id, { onDelete: 'set null' }),
  /** The application logged from this kit. Cleared if that application is deleted. */
  applicationId: uuid('application_id').references(() => applications.id, { onDelete: 'set null' }),
  updatedAt: timestamp('updated_at', { withTimezone: true }).notNull(),
});
