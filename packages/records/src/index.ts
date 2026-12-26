/**
 * The typed records that modules exchange and that the API contract exposes.
 * Plain data only: timestamps are ISO strings, unknown text is an empty string.
 * Every free-text field has a length limit (spec 5.5).
 */
import { z } from 'zod';

const text = (max: number) => z.string().max(max);
const Timestamp = z.iso.datetime();

// ---- M2 Resume review -------------------------------------------------------

export const ResumeKindSchema = z.enum(['pdf', 'docx', 'text']);
export type ResumeKind = z.infer<typeof ResumeKindSchema>;

export const MAX_RESUME_TEXT = 60_000;

export const ResumeSchema = z.object({
  id: z.uuid(),
  fileName: text(255),
  kind: ResumeKindSchema,
  extractedText: text(MAX_RESUME_TEXT),
  /** Set when the user has checked the extracted text. */
  textConfirmedAt: Timestamp.nullable(),
  createdAt: Timestamp,
});
export type Resume = z.infer<typeof ResumeSchema>;

export const ProfileSchema = z.object({
  contact: z.object({
    name: text(120),
    email: text(200),
    phone: text(60),
    location: text(120),
    links: z.array(text(300)).max(10),
  }),
  summary: text(1500),
  education: z
    .array(
      z.object({
        institution: text(200),
        credential: text(200),
        field: text(200),
        startDate: text(40),
        endDate: text(40),
        details: z.array(text(600)).max(12),
      }),
    )
    .max(10),
  experience: z
    .array(
      z.object({
        organization: text(200),
        title: text(200),
        location: text(120),
        startDate: text(40),
        endDate: text(40),
        highlights: z.array(text(800)).max(20),
      }),
    )
    .max(20),
  projects: z
    .array(
      z.object({
        name: text(200),
        description: text(1000),
        technologies: z.array(text(80)).max(30),
        highlights: z.array(text(800)).max(12),
      }),
    )
    .max(20),
  skills: z.array(z.object({ name: text(80), category: text(60) })).max(120),
  certifications: z.array(z.object({ name: text(200), issuer: text(200), date: text(40) })).max(20),
});
export type Profile = z.infer<typeof ProfileSchema>;

export const ProfileRecordSchema = z.object({
  resumeId: z.uuid(),
  data: ProfileSchema,
  /** "extracted" straight from the model, or "edited" once the user has saved changes. */
  origin: z.enum(['extracted', 'edited']),
  updatedAt: Timestamp,
});
export type ProfileRecord = z.infer<typeof ProfileRecordSchema>;

// ---- M3 Role discovery ------------------------------------------------------

export const ExperienceLevelSchema = z.enum(['entry', 'junior', 'mid', 'senior']);
export type ExperienceLevel = z.infer<typeof ExperienceLevelSchema>;

export const EmploymentTypeSchema = z.enum(['full_time', 'part_time', 'internship']);
export type EmploymentType = z.infer<typeof EmploymentTypeSchema>;

export const ArrangementSchema = z.enum(['remote', 'hybrid', 'on_site']);
export type Arrangement = z.infer<typeof ArrangementSchema>;

/** What the user enters to describe the job they want (RR-4). */
export const TargetInputSchema = z.object({
  title: z.string().trim().min(2).max(120),
  level: ExperienceLevelSchema,
  employmentType: EmploymentTypeSchema,
  /** Any of remote, hybrid, on-site; at least one. */
  arrangements: z.array(ArrangementSchema).min(1).max(3),
  /** Optional US location. Empty means anywhere in the USA. */
  location: z.string().trim().max(120),
});
export type TargetInput = z.infer<typeof TargetInputSchema>;

export const TitleSuggestionSchema = z.object({
  title: text(120),
  description: text(700),
  typicalSeniority: text(160),
  differenceFromTarget: text(500),
});
export type TitleSuggestion = z.infer<typeof TitleSuggestionSchema>;

export const MAX_TITLE_SUGGESTIONS = 12;

/** RR-8: a plain summary of the target role at the chosen level. General knowledge from the model, not from the user's listings. */
export const RoleSummarySchema = z.object({
  title: text(160),
  level: ExperienceLevelSchema,
  employmentType: EmploymentTypeSchema,
  summary: text(700),
  dayToDay: z.array(text(240)).min(1).max(8),
  requirements: z.array(text(240)).min(1).max(10),
  writtenAt: Timestamp,
});
export type RoleSummary = z.infer<typeof RoleSummarySchema>;

export const TargetSchema = TargetInputSchema.extend({
  /** Other titles this job goes by (RR-6). Empty until discovery has run. */
  suggestedTitles: z.array(TitleSuggestionSchema).max(MAX_TITLE_SUGGESTIONS),
  /** The suggested titles the user chose to pursue (RR-7). The target title is always pursued. */
  chosenTitles: z.array(text(120)).max(MAX_TITLE_SUGGESTIONS),
  updatedAt: Timestamp,
});
export type Target = z.infer<typeof TargetSchema>;

// ---- M7 Apply and track -----------------------------------------------------

/** A calendar date with no time, such as 2026-12-24. */
export const DateOnlySchema = z.iso.date();

export const MAX_VERSION_NAME = 80;

/** A named, editable copy of the user's real resume, tied to the file it came from (RR-26). */
export const ResumeVersionSchema = z.object({
  id: z.uuid(),
  name: text(MAX_VERSION_NAME),
  /** The uploaded resume this version was made from. */
  resumeId: z.uuid(),
  fileName: text(255),
  kind: ResumeKindSchema,
  text: text(MAX_RESUME_TEXT),
  /** The milestone this version marks, if any, such as "After the SQL certificate". */
  milestone: text(160),
  createdAt: Timestamp,
  updatedAt: Timestamp,
});
export type ResumeVersion = z.infer<typeof ResumeVersionSchema>;

export const StageSchema = z.enum([
  'applied',
  'assessment',
  'interview',
  'follow_up',
  'offer',
  'rejected',
  'ghosted',
  'withdrawn',
]);
export type Stage = z.infer<typeof StageSchema>;

/** Stages a user can add after logging. "applied" is recorded once, when the application is logged. */
export const LaterStageSchema = StageSchema.exclude(['applied']);

export const ApplicationSourceSchema = z.enum([
  'company_site',
  'linkedin',
  'indeed',
  'handshake',
  'job_board',
  'referral',
  'recruiter',
  'career_fair',
  'other',
]);
export type ApplicationSource = z.infer<typeof ApplicationSourceSchema>;

export const CompanySchema = z.object({ id: z.uuid(), name: text(160) });
export type Company = z.infer<typeof CompanySchema>;

/** One job at one company (RR-36). */
export const PositionSchema = z.object({
  id: z.uuid(),
  companyId: z.uuid(),
  title: text(160),
  /** The group of similar titles this one belongs to, such as "Data Analyst". */
  titleFamily: text(160),
  level: ExperienceLevelSchema,
  employmentType: EmploymentTypeSchema,
  arrangement: ArrangementSchema,
});
export type Position = z.infer<typeof PositionSchema>;

export const StageEventSchema = z.object({
  /** Null for a stage the app worked out itself and did not store. */
  id: z.uuid().nullable(),
  stage: StageSchema,
  occurredOn: DateOnlySchema,
  note: text(300),
  /** True when the app marked this ghosted because nothing was heard for the set number of days. */
  automatic: z.boolean(),
});
export type StageEvent = z.infer<typeof StageEventSchema>;

const WebLink = z
  .string()
  .trim()
  .max(600)
  .refine((v) => v === '' || /^https?:\/\/\S+$/i.test(v), 'Links must start with http:// or https://');

/** What the user enters to log an application (RR-27). */
export const ApplicationInputSchema = z
  .object({
    companyName: z.string().trim().min(1).max(160),
    positionTitle: z.string().trim().min(2).max(160),
    /** Empty to have it worked out from the title. */
    titleFamily: z.string().trim().max(160),
    level: ExperienceLevelSchema,
    employmentType: EmploymentTypeSchema,
    arrangement: ArrangementSchema,
    link: WebLink,
    source: ApplicationSourceSchema,
    appliedOn: DateOnlySchema,
    resumeVersionId: z.uuid(),
    notes: z.string().trim().max(600),
  })
  .strict();
export type ApplicationInput = z.infer<typeof ApplicationInputSchema>;

/**
 * A correction to a logged application. The resume sent is not part of it:
 * the copy taken when the application was logged never changes (RR-38).
 */
export const ApplicationEditSchema = ApplicationInputSchema.omit({ resumeVersionId: true }).extend({ applicationId: z.uuid() });
export type ApplicationEdit = z.infer<typeof ApplicationEditSchema>;

export const ApplicationSchema = z.object({
  id: z.uuid(),
  company: CompanySchema,
  position: PositionSchema,
  link: text(600),
  source: ApplicationSourceSchema,
  appliedOn: DateOnlySchema,
  notes: text(600),
  /** The resume that was sent, as recorded when the application was logged (RR-38). */
  resume: z.object({ versionId: z.uuid(), versionName: text(MAX_VERSION_NAME), fileName: text(255) }),
  /** Oldest first. */
  stages: z.array(StageEventSchema).max(200),
  /** The latest stage, and the date it was reached. */
  status: StageSchema,
  statusSince: DateOnlySchema,
  createdAt: Timestamp,
});
export type Application = z.infer<typeof ApplicationSchema>;

/** The exact resume sent with an application. Never changes after it is taken (RR-38). */
export const ResumeSnapshotSchema = z.object({
  applicationId: z.uuid(),
  versionId: z.uuid(),
  versionName: text(MAX_VERSION_NAME),
  fileName: text(255),
  kind: ResumeKindSchema,
  text: text(MAX_RESUME_TEXT),
  /** Where the copy of the file is kept on this computer. */
  fileStoredAt: text(1000),
  takenAt: Timestamp,
});
export type ResumeSnapshot = z.infer<typeof ResumeSnapshotSchema>;

/** A company with its positions and how many applications each holds (RR-36). */
export const CompanySummarySchema = CompanySchema.extend({
  positions: z.array(PositionSchema.extend({ applicationCount: z.number().int().nonnegative() })).max(2000),
  applicationCount: z.number().int().nonnegative(),
});
export type CompanySummary = z.infer<typeof CompanySummarySchema>;

export const GHOST_AFTER_DAYS_DEFAULT = 30;
export const FOLLOW_UP_AFTER_DAYS_DEFAULT = 7;
export const TrackerSettingsSchema = z
  .object({
    /** Days without an answer before an application counts as ghosted (RR-28). */
    ghostAfterDays: z.number().int().min(7).max(180),
    /** Days without an answer before a follow-up is suggested (RR-30). Must be fewer than ghostAfterDays. */
    followUpAfterDays: z.number().int().min(3).max(60).default(FOLLOW_UP_AFTER_DAYS_DEFAULT),
  })
  .strict();
export type TrackerSettingsInput = z.input<typeof TrackerSettingsSchema>;
export type TrackerSettings = z.infer<typeof TrackerSettingsSchema>;

// ---- M7 Outcomes: what worked (Sprint 3) ---------------------------------------

/**
 * A node of the outcome tree (spec 4.7, RR-29). "applications" is the root;
 * assessment, interview and offer are stages reached; the rest are how an
 * application stands now.
 */
export const OutcomeKindSchema = z.enum([
  'applications',
  'assessment',
  'interview',
  'offer',
  'in_progress',
  'withdrawn',
  'rejected',
  'ghosted',
]);
export type OutcomeKind = z.infer<typeof OutcomeKindSchema>;

export interface OutcomeNode {
  /** The path from the root, such as "applications/assessment/interview". */
  id: string;
  kind: OutcomeKind;
  count: number;
  applicationIds: string[];
  children: OutcomeNode[];
}
export const OutcomeNodeSchema: z.ZodType<OutcomeNode> = z.lazy(() =>
  z.object({
    id: text(200),
    kind: OutcomeKindSchema,
    count: z.number().int().nonnegative(),
    applicationIds: z.array(z.uuid()).max(5000),
    children: z.array(OutcomeNodeSchema).max(8),
  }),
);

export const OutcomeFilterSchema = z
  .object({
    resumeVersionId: z.uuid().nullable(),
    companyId: z.uuid().nullable(),
    /** Matches part of the position title or title family. Empty for any. */
    title: z.string().trim().max(160),
    /** Applied on or after, and on or before. */
    from: DateOnlySchema.nullable(),
    to: DateOnlySchema.nullable(),
  })
  .strict();
export type OutcomeFilter = z.infer<typeof OutcomeFilterSchema>;

export const OutcomeTreeSchema = z.object({
  /** Applications before filtering. */
  total: z.number().int().nonnegative(),
  root: OutcomeNodeSchema,
  /** How every application in the tree stands now, largest first. */
  totals: z.array(z.object({ kind: OutcomeKindSchema, count: z.number().int().nonnegative() })).max(8),
});
export type OutcomeTree = z.infer<typeof OutcomeTreeSchema>;

export const FurthestStageSchema = z.enum(['applied', 'assessment', 'interview', 'offer']);
export type FurthestStage = z.infer<typeof FurthestStageSchema>;

/** How one resume version did across the applications a search matched (RR-37). */
export const ProvenResumeSchema = z.object({
  versionId: z.uuid(),
  versionName: text(MAX_VERSION_NAME),
  applications: z.number().int().positive(),
  furthest: FurthestStageSchema,
  reached: z.object({
    assessment: z.number().int().nonnegative(),
    interview: z.number().int().nonnegative(),
    offer: z.number().int().nonnegative(),
  }),
  /** Each application it was used for, most recent first. */
  uses: z
    .array(
      z.object({
        applicationId: z.uuid(),
        company: text(160),
        position: text(160),
        appliedOn: DateOnlySchema,
        furthest: FurthestStageSchema,
        status: StageSchema,
      }),
    )
    .max(5000),
});
export type ProvenResume = z.infer<typeof ProvenResumeSchema>;

export const ProvenResumesSchema = z.object({
  query: text(160),
  matched: z.number().int().nonnegative(),
  /** Best first: furthest stage reached, then how often. */
  resumes: z.array(ProvenResumeSchema).max(500),
});
export type ProvenResumes = z.infer<typeof ProvenResumesSchema>;

/** Applications that have waited long enough to follow up on (RR-30). */
export const FollowUpsSchema = z.object({
  followUpAfterDays: z.number().int().positive(),
  due: z
    .array(
      z.object({
        application: ApplicationSchema,
        /** The stage still waiting on an answer, and when it was recorded. */
        waitingSince: DateOnlySchema,
        daysWaiting: z.number().int().nonnegative(),
        /** When it will count as ghosted if nothing changes. */
        ghostsOn: DateOnlySchema,
      }),
    )
    .max(5000),
});
export type FollowUps = z.infer<typeof FollowUpsSchema>;

// ---- M1 Listing intake -------------------------------------------------------

export const MAX_LISTING_TEXT = 40_000;
export const MAX_BATCH_LISTINGS = 500;

/** How the user added a listing themselves. */
export const UserListingOriginSchema = z.enum(['pasted', 'file', 'batch']);
/** How any listing arrived: added by the user, or collected from a source (RR-10). */
export const ListingOriginSchema = z.enum(['pasted', 'file', 'batch', 'collected']);
export type ListingOrigin = z.infer<typeof ListingOriginSchema>;

/** Employer job boards the app reads, one employer per board. */
export const BoardSourceSchema = z.enum(['greenhouse', 'lever', 'ashby', 'workday']);
export type BoardSource = z.infer<typeof BoardSourceSchema>;
/** Where a listing came from. 'user' covers pasted, saved and imported listings. */
export const ListingSourceSchema = z.enum(['user', 'greenhouse', 'lever', 'ashby', 'workday', 'himalayas', 'usajobs', 'adzuna', 'linkedin', 'simplify', 'indeed']);
export type ListingSource = z.infer<typeof ListingSourceSchema>;

/** What could be read from pasted text or a saved file, for the user to check. Nothing is stored yet. */
export const ListingDraftSchema = z.object({
  title: text(160),
  company: text(160),
  link: text(600),
  location: text(160),
  arrangement: ArrangementSchema.nullable(),
  text: text(MAX_LISTING_TEXT),
  origin: UserListingOriginSchema,
  sourceFileName: text(255),
});
export type ListingDraft = z.infer<typeof ListingDraftSchema>;

export const ListingInputSchema = z
  .object({
    title: z.string().trim().min(2).max(160),
    company: z.string().trim().min(1).max(160),
    link: WebLink,
    location: z.string().trim().max(160),
    /** Null when the listing does not say. */
    arrangement: ArrangementSchema.nullable(),
    text: z.string().trim().max(MAX_LISTING_TEXT),
    origin: UserListingOriginSchema,
    sourceFileName: z.string().max(255),
  })
  .strict();
export type ListingInput = z.infer<typeof ListingInputSchema>;

/** One job listing, added by the user (RR-9) or collected from a source (RR-10). */
export const ListingSchema = z.object({
  id: z.uuid(),
  title: text(160),
  company: text(160),
  link: text(600),
  location: text(160),
  arrangement: ArrangementSchema.nullable(),
  text: text(MAX_LISTING_TEXT),
  origin: ListingOriginSchema,
  sourceFileName: text(255),
  source: ListingSourceSchema,
  /** Where to apply, when the source gives a separate link. Some sources require that this link is used. */
  applyLink: text(600),
  /** When the employer posted it, if the source says. */
  postedOn: DateOnlySchema.nullable(),
  /** Null when neither the source nor the wording says. */
  level: ExperienceLevelSchema.nullable(),
  employmentType: EmploymentTypeSchema.nullable(),
  /** When it was added or fetched. */
  addedAt: Timestamp,
  /** The target role it was collected or added for; empty for a listing from before searches were tracked. */
  search: text(160).default(''),
});
export type Listing = z.infer<typeof ListingSchema>;

export const ListingImportSchema = z.object({
  added: z.array(ListingSchema).max(MAX_BATCH_LISTINGS),
  /** Rows that matched a listing already held. */
  duplicates: z.number().int().nonnegative(),
  /** Rows that could not be used, with the row number in the file and why. */
  skipped: z.array(z.object({ row: z.number().int().positive(), reason: text(200) })).max(MAX_BATCH_LISTINGS),
});
export type ListingImport = z.infer<typeof ListingImportSchema>;

// ---- M1 Collecting listings (RR-10) -------------------------------------------

/** One employer's public job board that the user asked the app to read. */
export const BoardSchema = z.object({
  id: z.uuid(),
  source: BoardSourceSchema,
  /** The employer's name on that board service, taken from the careers-page address. */
  token: text(120),
  company: text(160),
  addedAt: Timestamp,
  lastFetchedAt: Timestamp.nullable(),
  /** When every job at this company was last catalogued (Workday only), and how many there were. */
  indexedAt: Timestamp.nullable().default(null),
  indexedJobs: z.number().int().nonnegative().default(0),
});
export type Board = z.infer<typeof BoardSchema>;

/** One job in a company's catalogue: enough to match a title without asking the company again. */
export const CatalogueJobSchema = z.object({
  /** The job's address on the company's site, after the site name. */
  path: text(400),
  title: text(200),
  location: text(200),
  /** Worked out when first seen (the site says only how many days ago), so it is approximate. */
  postedOn: DateOnlySchema.nullable(),
  firstSeenAt: Timestamp,
});
export type CatalogueJob = z.infer<typeof CatalogueJobSchema>;

/** Cataloguing runs in the background; this is how far it has got. */
export const IndexProgressSchema = z.object({
  state: z.enum(['idle', 'running', 'done', 'failed']),
  startedAt: Timestamp.nullable(),
  /** Companies finished and companies in all. */
  done: z.number().int().nonnegative(),
  total: z.number().int().nonnegative(),
  current: text(160),
  /** Jobs catalogued in this run. */
  jobs: z.number().int().nonnegative(),
  /** Companies that could not be read this time. */
  failed: z.array(z.object({ company: text(160), error: text(240) })).max(400),
  stopped: z.boolean(),
  error: text(300),
});
export type IndexProgress = z.infer<typeof IndexProgressSchema>;

/** Search sites that need a free key the user registers for. */
export const KeyedSourceSchema = z.enum(['usajobs', 'adzuna', 'brightdata']);
export type KeyedSource = z.infer<typeof KeyedSourceSchema>;
/** Whether each key is saved. The keys themselves never leave the server. */
export const SourceKeyStatusSchema = z.object({
  usajobs: z.object({ configured: z.boolean(), savedAt: Timestamp.nullable() }),
  adzuna: z.object({ configured: z.boolean(), savedAt: Timestamp.nullable() }),
  /** Bright Data, a paid service that supplies LinkedIn postings. */
  brightdata: z.object({ configured: z.boolean(), savedAt: Timestamp.nullable() }).default({ configured: false, savedAt: null }),
});
export type SourceKeyStatus = z.infer<typeof SourceKeyStatusSchema>;

/** A ready-made list of employers the user can add in one step. */
export const StarterListSchema = z.object({
  id: text(40),
  name: text(120),
  /** Where the list came from and when each entry was checked. */
  note: text(600),
  /** Employers whose job board the app can read. */
  readable: z
    .array(z.object({ company: text(160), source: BoardSourceSchema, token: text(120), inFortune500: z.boolean(), added: z.boolean() }))
    .max(300),
  /** Employers on the list whose jobs are on a system the app does not read; listings from these are pasted. */
  pasteOnly: z.array(z.object({ company: text(160), careersUrl: text(600) })).max(300),
});
export type StarterList = z.infer<typeof StarterListSchema>;

/** What one source returned during a collection run. */
export const SourceResultSchema = z.object({
  source: ListingSourceSchema,
  /** The employer for a board; the site name for a search source. */
  label: text(160),
  /** Listings the source returned. */
  fetched: z.number().int().nonnegative(),
  /** Of those, how many fit the target's titles and filters. */
  matched: z.number().int().nonnegative(),
  added: z.number().int().nonnegative(),
  duplicates: z.number().int().nonnegative(),
  /** Empty when the source answered. */
  error: text(240),
});
export type SourceResult = z.infer<typeof SourceResultSchema>;

export const CollectionReportSchema = z.object({
  ranAt: Timestamp,
  /** The titles searched for. */
  titles: z.array(text(120)).max(20),
  sources: z.array(SourceResultSchema).max(400),
  added: z.number().int().nonnegative(),
  /** True when the run stopped at the limit on listings added in one run. */
  reachedLimit: z.boolean(),
  /** True when the user stopped the run before every source was asked. */
  stopped: z.boolean().default(false),
});
export type CollectionReport = z.infer<typeof CollectionReportSchema>;

/** What the user chooses for one collection run. */
export const CollectionSourceSchema = z.enum(['boards', 'workday', 'himalayas', 'usajobs', 'adzuna', 'simplify', 'linkedin', 'indeed']);
export type CollectionSource = z.infer<typeof CollectionSourceSchema>;

export const CollectionOptionsSchema = z.object({
  /** Keep only listings posted within this many days. Null keeps any date; a listing with no date is always kept. */
  postedWithinDays: z.number().int().min(1).max(365).nullable().default(null),
  /** Ask every source again now, instead of reusing an answer from the last day. Jobs already opened are still not opened again. */
  refresh: z.boolean().default(false),
  /**
   * Search the Workday companies that have not been catalogued. This is slow (minutes for each job title).
   * On by default: a company the user added is a company to search. False leaves them out of one run.
   */
  includeWorkday: z.boolean().default(true),
  /** The most LinkedIn postings to ask Bright Data for, for each job title. Each one returned is charged to the user. */
  linkedinLimit: z.union([z.literal(50), z.literal(100), z.literal(250)]).default(50),
  /** Also ask Bright Data for Indeed postings, up to the same number for each job title and charged the same way. */
  includeIndeed: z.boolean().default(false),
  /** For an internship target only: also keep full-time jobs that are plainly entry-level or junior. Off unless asked for. */
  entryLevelToo: z.boolean().default(false),
  /** Which sources this run asks; left out, every source that applies is asked. "boards" is Greenhouse, Lever and Ashby. */
  sources: z.array(CollectionSourceSchema).max(8).optional(),
});
export type CollectionOptions = z.infer<typeof CollectionOptionsSchema>;

/** A collection runs in the background; this is how far it has got. */
export const CollectionProgressSchema = z.object({
  state: z.enum(['idle', 'running', 'done', 'failed']),
  startedAt: Timestamp.nullable(),
  /** Sources finished and sources in all. */
  done: z.number().int().nonnegative(),
  total: z.number().int().nonnegative(),
  /** The source being asked now. */
  current: text(160),
  added: z.number().int().nonnegative(),
  /** Results so far while running, and the final report once done. */
  sources: z.array(SourceResultSchema).max(400),
  report: CollectionReportSchema.nullable(),
  error: text(300),
});
export type CollectionProgress = z.infer<typeof CollectionProgressSchema>;

// ---- M5 Requirements and patterns (RR-11, RR-12) ------------------------------

export const RequirementKindSchema = z.enum(['skill', 'education', 'experience', 'certification', 'project', 'knockout']);
export type RequirementKind = z.infer<typeof RequirementKindSchema>;
export const ImportanceSchema = z.enum(['required', 'preferred']);
export type Importance = z.infer<typeof ImportanceSchema>;

export const MAX_REQUIREMENTS = 60;

export const RequirementSchema = z.object({
  kind: RequirementKindSchema,
  /** A short common name, such as "SQL" or "Bachelor's degree", so the same requirement matches across listings. */
  name: text(80),
  importance: ImportanceSchema,
  /** The listing's own wording, shortened. */
  detail: text(240),
});
export type Requirement = z.infer<typeof RequirementSchema>;

/** What the model returns for one listing (RR-11). */
export const ExtractedRequirementsSchema = z.object({
  requirements: z.array(RequirementSchema).max(MAX_REQUIREMENTS),
  /** The least experience the listing accepts, in years. Null when it does not say. */
  minYearsExperience: z.number().int().min(0).max(40).nullable(),
});
export type ExtractedRequirements = z.infer<typeof ExtractedRequirementsSchema>;

export const ListingRequirementsSchema = ExtractedRequirementsSchema.extend({
  listingId: z.uuid(),
  extractedAt: Timestamp,
});
export type ListingRequirements = z.infer<typeof ListingRequirementsSchema>;

/** How much reading is left to do, and what it is likely to cost. */
export const ExtractionStatusSchema = z.object({
  listings: z.number().int().nonnegative(),
  extracted: z.number().int().nonnegative(),
  pending: z.number().int().nonnegative(),
  /** Listings with too little text to read. */
  tooShort: z.number().int().nonnegative(),
  estimate: z.object({
    model: text(80),
    inputTokens: z.number().int().nonnegative(),
    outputTokens: z.number().int().nonnegative(),
    /** Null when the price of the model in use is not known. */
    usd: z.number().nonnegative().nullable(),
  }),
});
export type ExtractionStatus = z.infer<typeof ExtractionStatusSchema>;

export const MAX_EXTRACTION_BATCH = 5;

export const ExtractionBatchSchema = z.object({
  done: z.number().int().nonnegative(),
  failed: z.array(z.object({ listingId: z.uuid(), title: text(160), reason: text(240) })).max(MAX_EXTRACTION_BATCH),
  /** Listings still waiting, not counting the ones that just failed. */
  remaining: z.number().int().nonnegative(),
});
export type ExtractionBatch = z.infer<typeof ExtractionBatchSchema>;

export const PatternSchema = z.object({
  kind: RequirementKindSchema,
  name: text(80),
  /** Listings that require it. */
  required: z.number().int().nonnegative(),
  /** Listings that only prefer it. */
  preferred: z.number().int().nonnegative(),
  requiredShare: z.number().min(0).max(1),
  preferredShare: z.number().min(0).max(1),
});
export type Pattern = z.infer<typeof PatternSchema>;

/** RR-12: how often each requirement recurs across the listings read. */
export const PatternReportSchema = z.object({
  /** The title filter applied; empty for none. */
  title: text(160),
  /** Listings the shares are out of. */
  sampleSize: z.number().int().nonnegative(),
  /** Listings held that match the filter, read or not. */
  listings: z.number().int().nonnegative(),
  patterns: z.array(PatternSchema).max(400),
  experience: z.object({
    /** Listings that state a minimum. */
    stated: z.number().int().nonnegative(),
    /** How many listings ask for each minimum number of years. */
    byYears: z.array(z.object({ years: z.number().int().min(0).max(40), listings: z.number().int().positive() })).max(41),
  }),
});
export type PatternReport = z.infer<typeof PatternReportSchema>;

// ---- M2 Parser view (RR-14) -------------------------------------------------

export const ResumeSectionKindSchema = z.enum(['summary', 'education', 'experience', 'projects', 'skills', 'certifications', 'other']);
export type ResumeSectionKind = z.infer<typeof ResumeSectionKindSchema>;

export const ParseProblemSchema = z.object({
  id: text(40),
  /** How likely it is to cost the applicant: high means a field is lost. */
  severity: z.enum(['high', 'medium', 'low']),
  problem: text(300),
  fix: text(400),
});
export type ParseProblem = z.infer<typeof ParseProblemSchema>;

/** What a plain text parser recovers from the resume, with what it would miss (RR-14). No model is involved. */
export const ParserViewSchema = z.object({
  resumeId: z.uuid(),
  characters: z.number().int().nonnegative(),
  words: z.number().int().nonnegative(),
  lines: z.number().int().nonnegative(),
  contact: z.object({
    name: text(120),
    email: text(200),
    phone: text(60),
    location: text(120),
    links: z.array(text(300)).max(10),
  }),
  /** In the order they appear. */
  sections: z
    .array(
      z.object({
        kind: ResumeSectionKindSchema,
        heading: text(120),
        /** The line the heading is on, counted from 1. */
        line: z.number().int().positive(),
        words: z.number().int().nonnegative(),
      }),
    )
    .max(40),
  /** Standard sections no heading was found for. */
  missingSections: z.array(ResumeSectionKindSchema).max(6),
  dates: z.array(z.object({ text: text(60), line: z.number().int().positive(), section: text(120) })).max(80),
  problems: z.array(ParseProblemSchema).max(30),
});
export type ParserView = z.infer<typeof ParserViewSchema>;

// ---- M6 Investment and what may change (RR-19) ------------------------------

export const VARIANTS_DEFAULT = 6;

/** How much the user will invest and which parts of the resume a roadmap may add to. */
export const InvestmentPlanSchema = z
  .object({
    timeframe: z.object({ amount: z.number().int().min(1).max(120), unit: z.enum(['months', 'years']) }).strict(),
    hoursPerWeek: z.number().int().min(1).max(80),
    skills: z.boolean(),
    education: z
      .object({
        certification: z.boolean(),
        bachelors: z.boolean(),
        masters: z.boolean(),
        /** The college a degree would be taken at, if the user has one in mind. */
        college: z.string().trim().max(160),
      })
      .strict(),
    projects: z.boolean(),
    /** Off by default: when on, roles and durations toward a distant goal may be proposed. */
    workExperience: z.boolean(),
    variants: z.number().int().min(3).max(10),
  })
  .strict();
export type InvestmentPlan = z.infer<typeof InvestmentPlanSchema>;

export const InvestmentPlanRecordSchema = z.object({
  plan: InvestmentPlanSchema,
  /** Null until the user has saved it; the plan is then the defaults. */
  savedAt: Timestamp.nullable(),
  /** The timeframe in weeks, and the hours it comes to. */
  weeks: z.number().int().positive(),
  totalHours: z.number().int().positive(),
});
export type InvestmentPlanRecord = z.infer<typeof InvestmentPlanRecordSchema>;

// ---- M7 Application kit (RR-41, RR-42) --------------------------------------

const YesNo = z.enum(['', 'yes', 'no']);

/** Answers to the factual questions most forms ask. Entered once by the user; never sent to the model. */
export const ApplicantDetailsSchema = z
  .object({
    authorizedToWork: YesNo,
    needsSponsorship: YesNo,
    willingToRelocate: YesNo,
    availableFrom: z.string().trim().max(80),
    graduation: z.string().trim().max(60),
    gpa: z.string().trim().max(20),
    desiredPay: z.string().trim().max(80),
  })
  .strict();
export type ApplicantDetails = z.infer<typeof ApplicantDetailsSchema>;

export const MAX_KIT_ANSWER = 1500;
/** The open questions an application form most often asks. */
export const KIT_QUESTIONS = [
  { id: 'about', question: 'Tell us about yourself.' },
  { id: 'whyRole', question: 'Why are you interested in this role?' },
  { id: 'whyCompany', question: 'Why do you want to work at this company?' },
  { id: 'strengths', question: 'What makes you a good fit for this role?' },
  { id: 'example', question: 'Describe a project or experience relevant to this role.' },
] as const;
export const KitQuestionIdSchema = z.enum(['about', 'whyRole', 'whyCompany', 'strengths', 'example']);
export type KitQuestionId = z.infer<typeof KitQuestionIdSchema>;

/** What the model returns: one answer for each question. */
export const DraftedAnswersSchema = z.object({
  about: text(MAX_KIT_ANSWER),
  whyRole: text(MAX_KIT_ANSWER),
  whyCompany: text(MAX_KIT_ANSWER),
  strengths: text(MAX_KIT_ANSWER),
  example: text(MAX_KIT_ANSWER),
});
export type DraftedAnswers = z.infer<typeof DraftedAnswersSchema>;

export const KitAnswerSchema = z.object({ id: KitQuestionIdSchema, question: text(200), answer: text(MAX_KIT_ANSWER) });
export type KitAnswer = z.infer<typeof KitAnswerSchema>;

/** Whether a listing has a kit and has been applied to, for the listing finder. */
export const KitStateSchema = z.object({
  listingId: z.uuid(),
  hasAnswers: z.boolean(),
  applicationId: z.uuid().nullable(),
});
export type KitState = z.infer<typeof KitStateSchema>;

/** Everything needed to fill in one application by hand (RR-41). */
// ---- RR-44: the application form filled for the person to review ----------------

/** One field of the form on the page, as the browser helper describes it: its label, never the page. */
export const FormFieldSchema = z
  .object({
    /** The helper's own mark for the field, so the value can be placed back. */
    id: z.string().max(40),
    label: z.string().max(400),
    name: z.string().max(200),
    /** "custom" is a drop-down the page draws itself, which cannot be set from outside. */
    type: z.enum(['text', 'email', 'tel', 'url', 'number', 'search', 'textarea', 'select', 'radio', 'checkbox', 'file', 'custom', 'other']),
    /** The choices of a list or a group of radio buttons, as shown. */
    options: z.array(z.string().max(200)).max(80),
    required: z.boolean(),
  })
  .strict();
export type FormField = z.infer<typeof FormFieldSchema>;

export const FormFillPlanSchema = z.object({
  /** The listing held that the page belongs to; null when none matched, and then no drafted answer is used. */
  listing: z.object({ id: z.uuid(), title: text(200), company: text(200) }).nullable(),
  /** The resume version chosen for that listing, to attach by hand. */
  resumeVersion: text(MAX_VERSION_NAME).nullable(),
  fills: z.array(z.object({ id: z.string().max(40), value: z.string().max(1500), from: text(80) })).max(300),
  /** Fields left to the person, each with the reason. "ask" is true when the helper may ask for the answer and keep it for next time. */
  left: z.array(z.object({ id: z.string().max(40), label: text(200), why: text(200), ask: z.boolean() })).max(300),
  /** File fields that ask for the resume, for the helper to attach the chosen file to. */
  attach: z.array(z.string().max(40)).max(5),
});
export type FormFillPlan = z.infer<typeof FormFillPlanSchema>;

/** An answer the person gave the helper once for a question on a form, kept to fill the same question next time. Never sent to the model. */
export const MAX_FORM_ANSWERS = 300;
export const FormAnswerSchema = z.object({ key: text(400), label: text(400), answer: text(1500), savedAt: Timestamp });
export type FormAnswer = z.infer<typeof FormAnswerSchema>;

export const ApplicationKitSchema = z.object({
  listing: ListingSchema,
  /** The address that opens the employer's form. Empty when the listing has none. */
  applyLink: text(600),
  /** The profile built from the current resume. Null until one has been built. */
  profile: ProfileSchema.nullable(),
  details: ApplicantDetailsSchema,
  /** Empty until answers have been drafted. */
  answers: z.array(KitAnswerSchema).max(12),
  answersDraftedAt: Timestamp.nullable(),
  /** True once the user has changed a drafted answer. */
  answersEdited: z.boolean(),
  /** False when the listing has too little text to draft answers from. */
  canDraft: z.boolean(),
  /** The resume version to attach: the one chosen for this listing, else the newest. Null when there is none yet. */
  resumeVersionId: z.uuid().nullable(),
  versions: z.array(ResumeVersionSchema.pick({ id: true, name: true, fileName: true, milestone: true })).max(500),
  /** Set once the application has been logged (RR-42). */
  applicationId: z.uuid().nullable(),
  appliedOn: DateOnlySchema.nullable(),
});
export type ApplicationKit = z.infer<typeof ApplicationKitSchema>;

// ---- M5 Analysis: how the resume reads against the benchmark (RR-15, RR-16, RR-20) ----

export const CoverageSchema = z.enum(['exact', 'near', 'missing']);
export type Coverage = z.infer<typeof CoverageSchema>;

/** One requirement of the benchmark and how the resume covers it (RR-15). */
export const RequirementMatchSchema = z.object({
  /** Kind and normalised name, as the pattern report groups it. */
  key: text(200),
  kind: RequirementKindSchema,
  name: text(80),
  /** Listings asking for it, and how many of those require it. */
  listings: z.number().int().nonnegative(),
  required: z.number().int().nonnegative(),
  share: z.number().min(0).max(1),
  /** exact: the resume states it. near: it states something close a keyword search may miss. missing: nothing shows it. */
  coverage: CoverageSchema,
  /** The resume's own words that show it. Empty when missing. */
  evidence: text(240),
  note: text(240),
});
export type RequirementMatch = z.infer<typeof RequirementMatchSchema>;

/** A condition that rejects an applicant outright, and whether the resume shows it is met. */
/** What a knockout condition is about. Most are standard terms no resume answers. */
export const KnockoutTopicSchema = z.enum(['authorization', 'screening', 'driving', 'physical', 'location', 'dates', 'other']);
export type KnockoutTopic = z.infer<typeof KnockoutTopicSchema>;

export const KnockoutCheckSchema = z.object({
  key: text(200),
  name: text(80),
  listings: z.number().int().nonnegative(),
  share: z.number().min(0).max(1),
  /** unknown: a resume does not say, so the user must check it themselves. */
  status: z.enum(['met', 'unmet', 'unknown']),
  note: text(240),
  /** Worked out by rule when the analysis is read. */
  topic: KnockoutTopicSchema.default('other'),
  /** True when the status comes from the user's saved application details, not from the resume. */
  fromDetails: z.boolean().default(false),
});
export type KnockoutCheck = z.infer<typeof KnockoutCheckSchema>;

export const LensSchema = z.enum(['recruiter', 'hiring_manager']);
export type Lens = z.infer<typeof LensSchema>;

/** What the model returns for one reading (RR-16). */
export const ReviewerVerdictSchema = z.object({
  verdict: z.enum(['advance', 'reject']),
  summary: text(400),
  reasons: z
    .array(
      z.object({
        weighs: z.enum(['for', 'against']),
        point: text(240),
        /** The words of the resume the point rests on, or what is absent. */
        evidence: text(240),
      }),
    )
    .min(1)
    .max(8),
});
export type ReviewerVerdict = z.infer<typeof ReviewerVerdictSchema>;

/** How many applicants the reader is choosing among, which sets how high the bar for advancing is. */
export const CompetitionSchema = z.enum(['few', 'typical', 'high']);
export type Competition = z.infer<typeof CompetitionSchema>;

export const LensReadingSchema = ReviewerVerdictSchema.extend({ lens: LensSchema, readAt: Timestamp, competition: CompetitionSchema.default('typical') });
export type LensReading = z.infer<typeof LensReadingSchema>;

/** The parts of a resume an addition can go in. Each maps to a toggle of the plan (RR-19). */
export const AdditionFieldSchema = z.enum(['skill', 'certification', 'bachelors', 'masters', 'project', 'work_experience']);
export type AdditionField = z.infer<typeof AdditionFieldSchema>;

export const MAX_ADDITIONS = 20;

/** Something the user could add to their resume, with what it would take and which listings ask for it (RR-20). */
export const AdditionSchema = z.object({
  id: text(40),
  field: AdditionFieldSchema,
  name: text(120),
  /** What to do, concretely. */
  what: text(400),
  effortHours: z.number().int().min(1).max(20000),
  prerequisites: z.array(text(160)).max(6),
  /** The readers' objections it would answer, in their words. An addition rests on a requirement, an objection, or both. */
  answers: z.array(text(240)).max(8).default([]),
  /** The benchmark requirements it would cover, with how many listings ask for each. */
  evidence: z
    .array(z.object({ key: text(200), name: text(80), kind: RequirementKindSchema, listings: z.number().int().nonnegative(), required: z.number().int().nonnegative(), share: z.number().min(0).max(1) }))
    .max(12),
  /** True when it fits inside the hours of the plan on its own. */
  fitsBudget: z.boolean(),
});
export type Addition = z.infer<typeof AdditionSchema>;

/** The areas a resume is compared with the rival's in. */
export const RivalAreaSchema = z.enum(['skills', 'experience', 'projects', 'education', 'results']);
export type RivalArea = z.infer<typeof RivalAreaSchema>;

/** An invented applicant: the typical one who gets advanced for the role in a pool of the chosen size. Never a real person. */
/**
 * What people who hold the target job had when they started it (RR-51): counts
 * across a group of public profiles, never a person. Nothing that could name
 * anyone is kept: no name, link, employer or date.
 */
export const HiredStatsSchema = z.object({
  /** Profiles in which the job was found, which is what every count below is out of. */
  people: z.number().int().nonnegative(),
  /** Of those, how many gave the month they started, so that dates could be used. */
  dated: z.number().int().nonnegative(),
  priorRolesMedian: z.number().nonnegative(),
  noPriorRole: z.number().int().nonnegative(),
  priorInternship: z.number().int().nonnegative(),
  /** Earlier job titles several of them share, most common first. */
  priorTitles: z.array(z.object({ title: text(80), people: z.number().int().positive() })).max(8),
  /** Months from the first job listed to starting this one; null when too few gave dates. */
  monthsBeforeMedian: z.number().nonnegative().nullable(),
  educationListed: z.number().int().nonnegative(),
  /** Still studying when they started, among those with dates. */
  studyingAtStart: z.number().int().nonnegative(),
  /** Years from finishing their studies to starting; null when too few gave dates. */
  yearsAfterStudyMedian: z.number().nonnegative().nullable(),
  /** What kinds of earlier jobs they held, sorted by rule from the job titles; each person counted once per kind. */
  priorKinds: z.array(z.object({ kind: text(60), people: z.number().int().positive() })).max(10).default([]),
  /** How long they typically stayed in an earlier job, in months; null when too few gave both dates. */
  tenureMonthsMedian: z.number().nonnegative().nullable().default(null),
  /** Highest degree stated by the time they started. */
  degrees: z.array(z.object({ level: text(40), people: z.number().int().positive() })).max(6).default([]),
  /** Fields of study several of them share. */
  studyFields: z.array(z.object({ field: text(80), people: z.number().int().positive() })).max(6).default([]),
  /** Certificates several of them list today; undated, so possibly gained after starting. */
  certificates: z.array(z.object({ name: text(100), people: z.number().int().positive() })).max(6).default([]),
  /** Listed on the profile today; these carry no dates, so they may have come after the job. */
  listedNow: z.object({ certifications: z.number().int().nonnegative(), projects: z.number().int().nonnegative(), volunteering: z.number().int().nonnegative(), awards: z.number().int().nonnegative(), courses: z.number().int().nonnegative(), languages: z.number().int().nonnegative() }),
});
export type HiredStats = z.infer<typeof HiredStatsSchema>;

export const HiredBaselineSchema = z.object({
  /** The target role it was gathered for. */
  title: text(160),
  ranAt: Timestamp,
  /** Profiles Bright Data returned, each charged to the user. */
  returned: z.number().int().nonnegative(),
  /** Which way of counting made it; an older one may be gathered afresh. */
  method: z.number().int().positive().default(1),
  /** Where the job title was looked for: the work history, or failing that the profile's own summary, which favours people who describe their job there. */
  via: z.enum(['experience', 'about']).default('experience'),
  /** Null when too few profiles showed the job to say anything without pointing at a person. */
  stats: HiredStatsSchema.nullable(),
});
export type HiredBaseline = z.infer<typeof HiredBaselineSchema>;

/** Sprint 11: the same counts gathered for one company the user holds listings for. The company is the one the user asked about; nothing else about anyone is kept. */
export const CompanyBaselineSchema = HiredBaselineSchema.extend({ company: text(160) });
export type CompanyBaseline = z.infer<typeof CompanyBaselineSchema>;

/** RR-31: how often one resume version drew a response, with the range the count supports. */
export const VersionRateSchema = z.object({
  versionId: z.uuid(),
  versionName: text(MAX_VERSION_NAME),
  applications: z.number().int().positive(),
  /** Applications that reached an assessment, an interview or an offer. */
  responses: z.number().int().nonnegative(),
  /** Still waiting on a first answer: counted in applications, since leaving them out would flatter a version. */
  waiting: z.number().int().nonnegative(),
  rate: z.number().min(0).max(1),
  low: z.number().min(0).max(1),
  high: z.number().min(0).max(1),
  /** False below the threshold: the rate is then not to be compared. */
  enough: z.boolean(),
});
export type VersionRate = z.infer<typeof VersionRateSchema>;
export const VersionRatesSchema = z.object({ minApplications: z.number().int().positive(), applications: z.number().int().nonnegative(), versions: z.array(VersionRateSchema).max(500) });
export type VersionRates = z.infer<typeof VersionRatesSchema>;

/** Sprint 11: a company the user holds listings for or has applied to. */
export const CompanyEntrySchema = z.object({
  key: text(160),
  name: text(160),
  listings: z.number().int().nonnegative(),
  /** Listings whose requirements have been read. */
  read: z.number().int().nonnegative(),
  /** Listings collected for the current target role. */
  current: z.number().int().nonnegative().default(0),
  applications: z.number().int().nonnegative(),
  /** Counts of people who hold the target role there are held. */
  gathered: z.boolean(),
  /** How many people those counts are of; 0 when none are held or too few showed the job. */
  people: z.number().int().nonnegative().default(0),
});
export type CompanyEntry = z.infer<typeof CompanyEntrySchema>;

export const RivalProfileSchema = z.object({
  headline: text(160),
  education: text(240),
  experience: z.array(text(240)).max(4),
  projects: z.array(text(240)).max(3),
  skills: z.array(text(60)).max(16),
});
export type RivalProfile = z.infer<typeof RivalProfileSchema>;

export const RivalAreaResultSchema = z.object({
  area: RivalAreaSchema,
  winner: z.enum(['you', 'rival', 'even']),
  /** What the resume shows in this area: its own words, or what is absent. */
  yours: text(240),
  theirs: text(240),
  why: text(320),
  /** Names of proposed additions that would help turn an area that is lost or even. Checked in code. */
  closes: z.array(text(160)).max(5),
});
export type RivalAreaResult = z.infer<typeof RivalAreaResultSchema>;

export const RivalComparisonSchema = z.object({
  competition: CompetitionSchema,
  rival: RivalProfileSchema,
  areas: z.array(RivalAreaResultSchema).min(1).max(5),
  winner: z.enum(['you', 'rival']),
  summary: text(500),
  ranAt: Timestamp,
  /** How many hired people's profiles the rival was built from; null when it was invented from the listings alone. */
  basedOnHired: z.number().int().positive().nullable().default(null),
  /** The one company those people hold the job at, when the counts were gathered for the company of the listing in focus; empty otherwise. */
  hiredCompany: text(160).default(''),
  /** The rival's lines that follow the counts from hired people rather than the listings. */
  typical: z.array(text(400)).max(12).default([]),
});
export type RivalComparison = z.infer<typeof RivalComparisonSchema>;

/** The recruiter and the hiring manager conferring: one verdict written after both have read (the owner asked for this on 24 December 2026). */
export const ConsensusSchema = z.object({
  competition: CompetitionSchema,
  verdict: z.enum(['advance', 'reject']),
  /** Whether the two had reached the same verdict on their own. Worked out in code. */
  agreed: z.boolean(),
  statement: text(700),
  /** How a disagreement was settled; empty when they agreed. */
  settled: text(400),
  strengths: z.array(text(240)).max(4),
  concerns: z.array(text(240)).max(4),
  /** The one change that would most improve the outcome. */
  change: text(320),
  ranAt: Timestamp,
});
export type Consensus = z.infer<typeof ConsensusSchema>;

export const AnalysisStepSchema = z.enum(['match', 'recruiter', 'hiring_manager', 'consensus', 'objections', 'additions', 'rival']);

/**
 * What the readers held against the resume, sorted by what the person can do
 * about it (the owner asked for this on 25 December 2026): reword a line,
 * supply a figure they already have, or go and do new work.
 */
export const ObjectionKindSchema = z.enum(['reword', 'evidence', 'new_work']);
export type ObjectionKind = z.infer<typeof ObjectionKindSchema>;
export const MAX_OBJECTIONS = 10;
/** How the person chose to answer an objection: their own words, the suggested rewording, or an invented example to see what it would change. */
export const FixModeSchema = z.enum(['mine', 'suggested', 'example']);
export type FixMode = z.infer<typeof FixModeSchema>;
export const ObjectionSchema = z.object({
  id: text(8),
  point: text(240),
  /** The words of the resume it is about, checked by code to be there; empty when it is about something absent. */
  quote: text(300),
  kind: ObjectionKindSchema,
  /** What the person should enter. */
  ask: text(200),
  /** For a rewording: a replacement using only what the resume states. */
  suggestion: text(300),
  /** A line that would answer it if true, with invented figures. Only ever used to try out a verdict; never written to a resume. */
  example: text(300),
  /** Null while skipped: the objection then stands. */
  choice: z.object({ mode: FixModeSchema, text: text(300) }).nullable().default(null),
});
export type Objection = z.infer<typeof ObjectionSchema>;
export type AnalysisStep = z.infer<typeof AnalysisStepSchema>;

/** The latest analysis of the current resume against the listings read. Each part is null until its step has run. */
export const GapAnalysisSchema = z.object({
  /** The setting the readers were last asked to read at. */
  competition: CompetitionSchema.default('typical'),
  /** The target title it was run for. */
  title: text(160),
  /** The resume it read, and the confirmed text's date, so a changed resume shows as out of date. */
  resumeId: z.uuid(),
  resumeConfirmedAt: Timestamp,
  /** The one listing it was run against, or null when it was run against every listing read. */
  focusListingId: z.uuid().nullable().default(null),
  /** You against an invented rival (the owner asked for this on 24 December 2026). */
  rival: RivalComparisonSchema.nullable().default(null),
  consensus: ConsensusSchema.nullable().default(null),
  match: z
    .object({
      /** Listings read into requirements when this ran: what the shares are out of. */
      sampleSize: z.number().int().nonnegative(),
      matches: z.array(RequirementMatchSchema).max(80),
      knockouts: z.array(KnockoutCheckSchema).max(30),
      ranAt: Timestamp,
    })
    .nullable(),
  readings: z.array(LensReadingSchema).max(2),
  /** The readers' objections and how the person answers each. choicesAt moves whenever an answer changes. */
  objections: z.object({ items: z.array(ObjectionSchema).max(MAX_OBJECTIONS), competition: CompetitionSchema, ranAt: Timestamp, choicesAt: Timestamp }).nullable().default(null),
  additions: z
    .object({
      items: z.array(AdditionSchema).max(MAX_ADDITIONS),
      /** The fields that were switched on in the plan when this ran. */
      fields: z.array(AdditionFieldSchema).max(6),
      budgetHours: z.number().int().positive(),
      ranAt: Timestamp,
    })
    .nullable(),
});
export type GapAnalysis = z.infer<typeof GapAnalysisSchema>;

/** What the Gaps page needs before and after a run. */
export const GapAnalysisStatusSchema = z.object({
  analysis: GapAnalysisSchema.nullable(),
  /** True when the resume has changed since the analysis ran. */
  stale: z.boolean(),
  ready: z.object({
    resumeConfirmed: z.boolean(),
    profile: z.boolean(),
    target: z.boolean(),
    /** Listings read into requirements. The benchmark needs at least one. */
    listingsRead: z.number().int().nonnegative(),
  }),
  estimate: z.object({ model: text(80), usd: z.number().nonnegative().nullable() }),
});
export type GapAnalysisStatus = z.infer<typeof GapAnalysisStatusSchema>;

// ---- M6 Variants: the roadmap (RR-21, RR-22, RR-23) -------------------------

/** How a resume fares against the listings read, worked out by rule from their requirements. */
export const ListingScoreSchema = z.object({
  /** Listings that could be judged: those with at least one requirement the match covers. */
  listings: z.number().int().nonnegative(),
  /** Listings whose keyword screen the resume would pass. */
  passes: z.number().int().nonnegative(),
  passRate: z.number().min(0).max(1),
  /** The 95% range for the pass rate, given how few listings there are. */
  low: z.number().min(0).max(1),
  high: z.number().min(0).max(1),
  /** The average share of each listing's requirements the resume shows, required ones counted double. */
  coverage: z.number().min(0).max(1),
});
export type ListingScore = z.infer<typeof ListingScoreSchema>;

/** An addition as the roadmap holds it: with the line it would add to the resume, and the addition it is an alternative to, if any. */
export const PlannedAdditionSchema = AdditionSchema.extend({
  line: text(240),
  /** The line with illustrative figures in place of its blanks: what the readers are shown, since a blank reads as an unfinished template. Never written to a resume. */
  readAs: text(240).default(''),
  alternativeTo: text(40).nullable().default(null),
});
export type PlannedAddition = z.infer<typeof PlannedAdditionSchema>;

/** A target resume: the current resume plus planned additions (RR-21). Existing history is never altered. */
export const VariantSchema = z.object({
  id: text(40),
  name: text(80),
  rationale: text(320),
  /** True when the app, not the model, put this combination together to make up the number. */
  byRule: z.boolean(),
  /** True when the user put it together themselves in the builder. */
  custom: z.boolean().default(false),
  /** The additions, each still only planned, with the line it would add to the resume once done. */
  additions: z.array(PlannedAdditionSchema).min(1).max(MAX_ADDITIONS),
  totalHours: z.number().int().positive(),
  score: ListingScoreSchema,
  /** passRate and coverage less the current resume's. */
  lift: z.number().min(-1).max(1),
  coverageLift: z.number().min(-1).max(1),
  /** The two readers on this variant, read as if the additions were done. Empty until read. */
  readings: z.array(LensReadingSchema).max(2),
});
export type Variant = z.infer<typeof VariantSchema>;

/** One step of the chosen variant, laid out in time (RR-23). */
export const MilestoneSchema = z.object({
  additionId: text(40),
  name: text(120),
  field: AdditionFieldSchema,
  what: text(400),
  line: text(240),
  hours: z.number().int().positive(),
  /** Weeks from the start, counted from 1. */
  startWeek: z.number().int().positive(),
  endWeek: z.number().int().positive(),
  startDate: DateOnlySchema,
  endDate: DateOnlySchema,
  prerequisites: z.array(text(160)).max(6),
  /** Set when the user records it as done (RR-24): the line as it then went on the resume, and the version made. */
  completedAt: Timestamp.nullable().default(null),
  resumeLine: text(240).default(''),
  versionId: z.uuid().nullable().default(null),
});
export type Milestone = z.infer<typeof MilestoneSchema>;

export const RoadmapStepSchema = z.enum(['variants', 'read']);
export type RoadmapStep = z.infer<typeof RoadmapStepSchema>;

export const RoadmapSchema = z.object({
  title: text(160),
  /** What it was built from. A change in any of these makes it out of date. */
  basis: z.object({ resumeId: z.uuid(), resumeConfirmedAt: Timestamp, additionsRanAt: Timestamp, planSavedAt: Timestamp.nullable(), fixesAt: Timestamp.nullable().default(null) }),
  /** The answers to the readers' objections that every variant was read with. An invented example is marked as such. */
  fixes: z.array(z.object({ point: text(240), mode: FixModeSchema, text: text(300) })).max(10).default([]),
  /** The readers' objections no fix answers, which only an addition could. */
  standing: z.array(text(240)).max(10).default([]),
  competition: CompetitionSchema,
  /** The share of a listing's requirements a resume must show to pass its keyword screen at this setting. */
  passMark: z.number().min(0).max(1),
  budgetHours: z.number().int().positive(),
  hoursPerWeek: z.number().int().positive(),
  weeks: z.number().int().positive(),
  current: z.object({ score: ListingScoreSchema, readings: z.array(LensReadingSchema).max(2) }),
  /** Best first. */
  variants: z.array(VariantSchema).max(30),
  /** Every addition a variant may be built from: those proposed on the Gaps page that fit the plan, and alternatives asked for since. */
  pool: z.array(PlannedAdditionSchema).max(80).default([]),
  chosenId: text(40).nullable(),
  plan: z
    .object({ startDate: DateOnlySchema, endDate: DateOnlySchema, weeks: z.number().int().positive(), fitsTimeframe: z.boolean(), milestones: z.array(MilestoneSchema).max(MAX_ADDITIONS), chosenAt: Timestamp })
    .nullable(),
  builtAt: Timestamp,
});
export type Roadmap = z.infer<typeof RoadmapSchema>;

export const RoadmapStatusSchema = z.object({
  roadmap: RoadmapSchema.nullable(),
  /** True when the resume, the additions or the plan changed since it was built. */
  stale: z.boolean(),
  ready: z.object({
    /** Additions proposed on the Gaps page that the plan's switches and hours allow. */
    additions: z.number().int().nonnegative(),
    matchRun: z.boolean(),
    listingsRead: z.number().int().nonnegative(),
    variantsWanted: z.number().int().positive(),
  }),
  estimate: z.object({ model: text(80), usd: z.number().nonnegative().nullable(), capUsd: z.number().positive(), requests: z.number().int().nonnegative() }),
});
export type RoadmapStatus = z.infer<typeof RoadmapStatusSchema>;

/** A roadmap variant or plan written out as a file (RR-25). */
export const RoadmapExportSchema = z.object({ fileName: text(120), markdown: text(60_000) });
export type RoadmapExport = z.infer<typeof RoadmapExportSchema>;

// ---- Tailoring a resume to one listing (RR-45) ------------------------------

/** The user's resume reordered and re-emphasised for one listing. A draft until the user saves it as a version. */
export const TailoredResumeSchema = z.object({
  listingId: z.uuid(),
  text: text(MAX_RESUME_TEXT),
  /** What was moved or re-emphasised, in plain words. */
  changes: z.array(text(240)).max(8),
  /** Numbers and names in the draft that are not in the original resume. Found by rule; the user must check them. */
  unverified: z.array(text(80)).max(20),
});
export type TailoredResume = z.infer<typeof TailoredResumeSchema>;

// ---- Keeping listings fresh (RR-13) -----------------------------------------

export const LISTING_MAX_AGE_DAYS_DEFAULT = 45;

export const ListingFreshnessSchema = z.object({
  /** A listing older than this is flagged. Counted from the day it was posted, or collected if that is not known. */
  maxAgeDays: z.number().int().min(7).max(365),
  old: z.array(z.object({ id: z.uuid(), days: z.number().int().nonnegative() })).max(20000),
  /** Listings that look like the same job held more than once: the one to keep and the copies. */
  duplicates: z.array(z.object({ keep: z.uuid(), remove: z.array(z.uuid()).min(1).max(50) })).max(5000),
});
export type ListingFreshness = z.infer<typeof ListingFreshnessSchema>;

/** What a combination of additions would do, worked out by rule before it is saved as a variant. */
/** One thing the listings ask for, and where it stands with a set of additions ticked. */
export const RequirementStateSchema = z.object({
  key: text(200),
  name: text(160),
  /** Listings that ask for it, of those in scope. */
  listings: z.number().int().nonnegative(),
  /** have: on the resume today. near: there in other words. covered: a ticked addition answers it. missing: nothing ticked does. */
  state: z.enum(['have', 'near', 'covered', 'missing']),
  /** Ticked additions that answer it; more than one is overlap. */
  by: z.array(text(40)).max(40),
  /** Every addition in the pool that would answer it, ticked or not. */
  canCover: z.array(text(40)).max(80),
});
export type RequirementState = z.infer<typeof RequirementStateSchema>;

export const VariantPreviewSchema = z.object({ totalHours: z.number().int().nonnegative(), fitsBudget: z.boolean(), score: ListingScoreSchema, lift: z.number().min(-1).max(1), coverageLift: z.number().min(-1).max(1), requirements: z.array(RequirementStateSchema).max(80).default([]) });
export type VariantPreview = z.infer<typeof VariantPreviewSchema>;

/** The one listing the Gaps and Roadmap pages are pointed at, if any, and the listings that could be chosen. */
export const FocusSchema = z.object({
  listingId: z.uuid().nullable(),
  options: z.array(z.object({ id: z.uuid(), title: text(200), company: text(200), location: text(200) })).max(5000),
});
export type Focus = z.infer<typeof FocusSchema>;

/** How one listing fares with the resume today and with a set of additions done, by rule. */
export const ListingMatchSchema = z.object({ listingId: z.uuid(), title: text(200), company: text(200), before: z.number().min(0).max(1), after: z.number().min(0).max(1) });
export const ListingMatchesSchema = z.object({ passMark: z.number().min(0).max(1), listings: z.array(ListingMatchSchema).max(5000) });
export type ListingMatches = z.infer<typeof ListingMatchesSchema>;
