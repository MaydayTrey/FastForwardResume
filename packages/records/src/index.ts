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
