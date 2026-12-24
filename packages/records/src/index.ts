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
export const TrackerSettingsSchema = z
  .object({
    /** Days without an answer before an application counts as ghosted (RR-28). */
    ghostAfterDays: z.number().int().min(7).max(180),
  })
  .strict();
export type TrackerSettings = z.infer<typeof TrackerSettingsSchema>;
