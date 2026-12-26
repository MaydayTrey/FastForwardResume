/**
 * The typed API contract. This is the only thing the interface knows about the
 * application: it never imports the core. Any shell (the local server today, a
 * hosted API or a browser extension later) serves these same routes.
 */
import { z } from 'zod';
import {
  AnalysisStepSchema,
  LensSchema,
  RoadmapSchema,
  RoadmapExportSchema,
  VariantPreviewSchema,
  FocusSchema,
  HiredBaselineSchema,
  FurthestStageSchema,
  CompanyBaselineSchema,
  CompanyEntrySchema,
  VersionRatesSchema,
  RoleSummarySchema,
  ListingMatchesSchema,
  TailoredResumeSchema,
  ListingFreshnessSchema,
  RoadmapStatusSchema,
  RoadmapStepSchema,
  CompetitionSchema,
  GapAnalysisSchema,
  GapAnalysisStatusSchema,
  ArrangementSchema,
  ApplicantDetailsSchema,
  ApplicationKitSchema,
  FormAnswerSchema,
  FormFieldSchema,
  FormFillPlanSchema,
  InvestmentPlanRecordSchema,
  InvestmentPlanSchema,
  KitQuestionIdSchema,
  KitStateSchema,
  MAX_KIT_ANSWER,
  ParserViewSchema,
  ApplicationEditSchema,
  ApplicationInputSchema,
  ApplicationSchema,
  CompanySummarySchema,
  BoardSchema,
  CollectionReportSchema,
  DateOnlySchema,
  ExtractionBatchSchema,
  ExtractionStatusSchema,
  ListingRequirementsSchema,
  MAX_EXTRACTION_BATCH,
  PatternReportSchema,
  StarterListSchema,
  CollectionOptionsSchema,
  CollectionProgressSchema,
  IndexProgressSchema,
  KeyedSourceSchema,
  SourceKeyStatusSchema,
  FollowUpsSchema,
  ListingDraftSchema,
  ListingImportSchema,
  ListingInputSchema,
  ListingSchema,
  MAX_LISTING_TEXT,
  OutcomeFilterSchema,
  OutcomeTreeSchema,
  ProvenResumesSchema,
  LaterStageSchema,
  MAX_RESUME_TEXT,
  MAX_VERSION_NAME,
  ProfileRecordSchema,
  ProfileSchema,
  ResumeSchema,
  ResumeSnapshotSchema,
  ResumeVersionSchema,
  TargetInputSchema,
  TargetSchema,
  TrackerSettingsSchema,
} from '@ffr/records';

// The interface gets its record types from here, never from the core.
export * from '@ffr/records';

export type Method = 'GET' | 'POST' | 'PUT' | 'DELETE';

export interface Route<I extends z.ZodType, O extends z.ZodType> {
  method: Method;
  path: string;
  input: I;
  output: O;
}

function route<I extends z.ZodType, O extends z.ZodType>(
  method: Method,
  path: string,
  input: I,
  output: O,
): Route<I, O> {
  return { method, path, input, output };
}

const Timestamp = z.iso.datetime();
const NoInput = z.object({}).strict();
// A file travels as base64 inside JSON; 5 MB of file is under 7 million characters.
const FileUpload = z.object({ fileName: z.string().min(1).max(255), contentBase64: z.string().min(1).max(7_000_000) }).strict();

export const StatusSchema = z.object({
  appVersion: z.string().max(40),
  /** When this machine's local data was first created. */
  dataCreatedAt: Timestamp,
  dataDirectory: z.string().max(1000),
  /** How many times the app has been started against this data. */
  launchCount: z.number().int().nonnegative(),
  /** The model used for analysis. */
  model: z.string().max(80),
});
export type Status = z.infer<typeof StatusSchema>;

export const NoticeItemSchema = z.object({
  what: z.string().max(120),
  detail: z.string().max(400),
});

export const PrivacyNoticeSchema = z.object({
  version: z.number().int().positive(),
  provider: z.string().max(120),
  sentToProvider: z.array(NoticeItemSchema).max(20),
  otherOutbound: z.array(NoticeItemSchema).max(20),
  staysLocal: z.array(z.string().max(200)).max(20),
  /** What this build actually sends today. */
  currentBuild: z.string().max(400),
  acknowledgedAt: Timestamp.nullable(),
});
export type PrivacyNotice = z.infer<typeof PrivacyNoticeSchema>;

export const ApiKeyStatusSchema = z.object({
  configured: z.boolean(),
  /** "environment" when ANTHROPIC_API_KEY is set, which overrides a saved key. */
  source: z.enum(['environment', 'saved']).nullable(),
  /** A masked hint such as "sk-ant-…a1B2". The key itself is never returned. */
  hint: z.string().max(40).nullable(),
  savedAt: Timestamp.nullable(),
  /** The local file the key is kept in. */
  storedIn: z.string().max(1000),
});
export type ApiKeyStatus = z.infer<typeof ApiKeyStatusSchema>;

export const HiredBaselineStateSchema = z.object({ baseline: HiredBaselineSchema.nullable(), lines: z.array(z.string()).max(12), role: z.string(), blocked: z.string(), outdated: z.boolean(), companies: z.number(), limit: z.number(), minPeople: z.number() });
export type HiredBaselineState = z.infer<typeof HiredBaselineStateSchema>;

/** Sprint 11: one company and one role there. */
export const CompanyPeopleStateSchema = z.object({ baseline: CompanyBaselineSchema.nullable(), lines: z.array(z.string()).max(12), role: z.string(), company: z.string(), blocked: z.string(), limit: z.number(), minPeople: z.number() });
export type CompanyPeopleState = z.infer<typeof CompanyPeopleStateSchema>;
const Reached = z.object({ assessment: z.number(), interview: z.number(), offer: z.number() });
export const CompanyViewSchema = z.object({
  company: z.object({ key: z.string(), name: z.string() }),
  role: z.string(),
  roles: z.array(z.object({ title: z.string(), listings: z.number() })).max(200),
  asks: PatternReportSchema,
  roleAsks: PatternReportSchema.nullable(),
  applications: z.object({ total: z.number(), responded: z.number(), uses: z.array(z.object({ applicationId: z.string(), position: z.string(), appliedOn: z.string(), versionName: z.string(), furthest: z.string(), status: z.string() })).max(200) }),
  worked: z.array(z.object({ versionId: z.string(), versionName: z.string(), applications: z.number(), furthest: FurthestStageSchema, reached: Reached })).max(500),
  people: CompanyPeopleStateSchema,
});
export type CompanyView = z.infer<typeof CompanyViewSchema>;
const CompanyInput = z.object({ company: z.string().min(1).max(160), role: z.string().max(160).default('') }).strict();

export const PersonSchema = z.object({ id: z.uuid(), name: z.string(), current: z.boolean() });
export type Person = z.infer<typeof PersonSchema>;
const PeopleSchema = z.object({ people: z.array(PersonSchema) });
const PersonName = z.string().trim().min(1).max(60);

export const contract = {
  // RR-52: more than one person in one installation.
  listPeople: route('GET', '/api/people', NoInput, PeopleSchema),
  addPerson: route('POST', '/api/people', z.object({ name: PersonName }).strict(), PeopleSchema),
  switchPerson: route('POST', '/api/people/switch', z.object({ id: z.uuid() }).strict(), PeopleSchema),
  renamePerson: route('POST', '/api/people/rename', z.object({ id: z.uuid(), name: PersonName }).strict(), PeopleSchema),
  getStatus: route('GET', '/api/status', NoInput, StatusSchema),
  getPrivacyNotice: route('GET', '/api/privacy-notice', NoInput, PrivacyNoticeSchema),
  acknowledgePrivacyNotice: route(
    'POST',
    '/api/privacy-notice/acknowledgement',
    z.object({ version: z.number().int().positive() }).strict(),
    PrivacyNoticeSchema,
  ),
  getApiKeyStatus: route('GET', '/api/settings/api-key', NoInput, ApiKeyStatusSchema),
  setApiKey: route(
    'PUT',
    '/api/settings/api-key',
    z.object({ apiKey: z.string().min(1).max(400) }).strict(),
    ApiKeyStatusSchema,
  ),
  removeApiKey: route('DELETE', '/api/settings/api-key', NoInput, ApiKeyStatusSchema),

  // M2 Resume review
  uploadResume: route(
    'POST',
    '/api/resumes',
    // The file travels as base64 inside JSON; 5 MB of file is under 7 million characters.
    z.object({ fileName: z.string().min(1).max(255), contentBase64: z.string().min(1).max(7_000_000) }).strict(),
    ResumeSchema,
  ),
  getResume: route('GET', '/api/resume', NoInput, z.object({ resume: ResumeSchema.nullable() })),
  confirmResumeText: route(
    'POST',
    '/api/resume/confirmation',
    z.object({ resumeId: z.uuid(), text: z.string().max(MAX_RESUME_TEXT + 5000) }).strict(),
    ResumeSchema,
  ),
  getProfile: route('GET', '/api/profile', NoInput, z.object({ profile: ProfileRecordSchema.nullable() })),
  extractProfile: route('POST', '/api/profile/extraction', z.object({ resumeId: z.uuid() }).strict(), ProfileRecordSchema),
  saveProfile: route('PUT', '/api/profile', z.object({ resumeId: z.uuid(), data: ProfileSchema }).strict(), ProfileRecordSchema),

  // M3 Role discovery
  getTarget: route('GET', '/api/target', NoInput, z.object({ target: TargetSchema.nullable() })),
  saveTarget: route('PUT', '/api/target', TargetInputSchema, TargetSchema),
  discoverTitles: route('POST', '/api/target/title-discovery', NoInput, TargetSchema),
  // RR-8: a plain summary of the role at the chosen level.
  getRoleSummary: route('GET', '/api/target/summary', NoInput, z.object({ summary: RoleSummarySchema.nullable() })),
  writeRoleSummary: route('POST', '/api/target/summary', NoInput, z.object({ summary: RoleSummarySchema })),
  chooseTitles: route(
    'PUT',
    '/api/target/chosen-titles',
    z.object({ titles: z.array(z.string().max(120)).max(12) }).strict(),
    TargetSchema,
  ),

  // M7 Apply and track. Paths are fixed; identifiers travel in the body.
  listResumeVersions: route('GET', '/api/resume-versions', NoInput, z.object({ versions: z.array(ResumeVersionSchema).max(500) })),
  // Go back to the resume a version was saved from, or remove a saved version.
  useResumeVersion: route('POST', '/api/resume-versions/use', z.object({ versionId: z.uuid() }).strict(), ResumeSchema),
  deleteResumeVersion: route('DELETE', '/api/resume-versions', z.object({ versionId: z.uuid() }).strict(), z.object({ deleted: z.literal(true) })),
  createResumeVersion: route(
    'POST',
    '/api/resume-versions',
    z.object({ resumeId: z.uuid(), name: z.string().max(MAX_VERSION_NAME + 40), milestone: z.string().max(200) }).strict(),
    ResumeVersionSchema,
  ),
  updateResumeVersion: route(
    'PUT',
    '/api/resume-versions',
    z
      .object({
        id: z.uuid(),
        name: z.string().max(MAX_VERSION_NAME + 40),
        milestone: z.string().max(200),
        text: z.string().max(MAX_RESUME_TEXT + 5000),
      })
      .strict(),
    ResumeVersionSchema,
  ),
  listApplications: route('GET', '/api/applications', NoInput, z.object({ applications: z.array(ApplicationSchema).max(5000) })),
  logApplication: route('POST', '/api/applications', ApplicationInputSchema, ApplicationSchema),
  updateApplication: route('PUT', '/api/applications', ApplicationEditSchema, ApplicationSchema),
  deleteApplication: route(
    'DELETE',
    '/api/applications',
    z.object({ applicationId: z.uuid() }).strict(),
    z.object({ deleted: z.literal(true) }),
  ),
  addStage: route(
    'POST',
    '/api/applications/stages',
    z.object({ applicationId: z.uuid(), stage: LaterStageSchema, occurredOn: DateOnlySchema, note: z.string().max(300) }).strict(),
    ApplicationSchema,
  ),
  removeStage: route(
    'DELETE',
    '/api/applications/stages',
    z.object({ applicationId: z.uuid(), stageId: z.uuid() }).strict(),
    ApplicationSchema,
  ),
  // RR-32: the tracker as a CSV file. Made and read on this computer.
  exportApplications: route('GET', '/api/applications/export', NoInput, z.object({ csv: z.string(), fileName: z.string(), count: z.number() })),
  importApplications: route('POST', '/api/applications/import', z.object({ csv: z.string().min(1).max(2_000_000), resumeVersionId: z.uuid() }).strict(), z.object({ added: z.number(), skipped: z.number(), errors: z.array(z.object({ row: z.number(), message: z.string() })).max(50) })),
  getResumeSnapshot: route('POST', '/api/applications/snapshot', z.object({ applicationId: z.uuid() }).strict(), ResumeSnapshotSchema),
  listCompanies: route('GET', '/api/companies', NoInput, z.object({ companies: z.array(CompanySummarySchema).max(5000) })),
  mergeCompanies: route(
    'POST',
    '/api/companies/merge',
    z.object({ fromId: z.uuid(), intoId: z.uuid() }).strict(),
    z.object({ companies: z.array(CompanySummarySchema).max(5000) }),
  ),
  getTrackerSettings: route('GET', '/api/tracker/settings', NoInput, TrackerSettingsSchema),
  saveTrackerSettings: route('PUT', '/api/tracker/settings', TrackerSettingsSchema, TrackerSettingsSchema),

  // M7 Outcomes: what worked
  getOutcomeTree: route('POST', '/api/outcomes/tree', OutcomeFilterSchema, OutcomeTreeSchema),
  findProvenResumes: route('POST', '/api/outcomes/proven-resumes', z.object({ query: z.string().max(160) }).strict(), ProvenResumesSchema),
  getFollowUps: route('GET', '/api/follow-ups', NoInput, FollowUpsSchema),

  // M1 Listing intake
  listListings: route('GET', '/api/listings', NoInput, z.object({ listings: z.array(ListingSchema).max(20000), kits: z.array(KitStateSchema).max(20000) })),
  draftListingFromText: route(
    'POST',
    '/api/listings/draft-from-text',
    z.object({ text: z.string().min(1).max(MAX_LISTING_TEXT + 20000) }).strict(),
    ListingDraftSchema,
  ),
  draftListingFromFile: route('POST', '/api/listings/draft-from-file', FileUpload, ListingDraftSchema),
  addListing: route('POST', '/api/listings', ListingInputSchema, ListingSchema),
  importListings: route('POST', '/api/listings/import', FileUpload, ListingImportSchema),
  deleteListing: route('DELETE', '/api/listings', z.object({ listingId: z.uuid() }).strict(), z.object({ deleted: z.literal(true) })),

  // M1 Collecting listings from sources
  listBoards: route('GET', '/api/boards', NoInput, z.object({ boards: z.array(BoardSchema).max(400) })),
  addBoard: route('POST', '/api/boards', z.object({ url: z.string().trim().min(4).max(600) }).strict(), BoardSchema),
  removeBoard: route('DELETE', '/api/boards', z.object({ boardId: z.uuid() }).strict(), z.object({ deleted: z.literal(true) })),
  listCompanyInsights: route('GET', '/api/company-insights', NoInput, z.object({ companies: z.array(CompanyEntrySchema).max(2000), role: z.string() })),
  getCompanyInsight: route('POST', '/api/company-insights/view', CompanyInput, CompanyViewSchema),
  gatherCompanyPeople: route('POST', '/api/company-insights/gather', CompanyInput, CompanyViewSchema),
  getVersionRates: route('GET', '/api/resume-versions/rates', NoInput, VersionRatesSchema),
  getHiredBaseline: route('GET', '/api/hired', NoInput, HiredBaselineStateSchema),
  runHiredBaseline: route('POST', '/api/hired/run', NoInput, HiredBaselineStateSchema),
  probeHiredFields: route('GET', '/api/probe/hired/fields', NoInput, z.object({ fields: z.array(z.object({ name: z.string(), type: z.string() })).max(500) })),
  probeHired: route(
    'POST',
    '/api/probe/hired',
    z.object({ conditions: z.array(z.object({ name: z.string().min(1).max(80), operator: z.enum(['=', 'includes']), value: z.string().min(2).max(120) }).strict()).min(2).max(4) }).strict(),
    z.object({ snapshotSize: z.number(), cost: z.number().nullable(), downloaded: z.number(), filled: z.record(z.string(), z.number()), lists: z.record(z.string(), z.object({ records: z.number(), keys: z.record(z.string(), z.number()), shapes: z.record(z.string(), z.array(z.string())) })) }),
  ),
  getSourceKeys: route('GET', '/api/settings/source-keys', NoInput, SourceKeyStatusSchema),
  setUsajobsKey: route('POST', '/api/settings/source-keys/usajobs', z.object({ email: z.string().min(3).max(200), key: z.string().min(1).max(200) }).strict(), SourceKeyStatusSchema),
  setAdzunaKey: route('POST', '/api/settings/source-keys/adzuna', z.object({ appId: z.string().min(1).max(80), appKey: z.string().min(1).max(200) }).strict(), SourceKeyStatusSchema),
  setBrightDataKey: route('POST', '/api/settings/source-keys/brightdata', z.object({ token: z.string().min(1).max(300) }).strict(), SourceKeyStatusSchema),
  removeSourceKey: route('DELETE', '/api/settings/source-keys', z.object({ source: KeyedSourceSchema }).strict(), SourceKeyStatusSchema),
  getStarterLists: route('GET', '/api/boards/starter', NoInput, z.object({ lists: z.array(StarterListSchema).max(10) })),
  removeBoards: route('POST', '/api/boards/remove', z.object({ listId: z.string().min(1).max(40).nullable() }).strict(), z.object({ removed: z.number().int().nonnegative(), boards: z.array(BoardSchema).max(400) })),
  addStarterCompanies: route('POST', '/api/boards/starter', z.object({ listId: z.string().min(1).max(40) }).strict(), z.object({ added: z.number().int().nonnegative(), boards: z.array(BoardSchema).max(400) })),
  startCatalogue: route('POST', '/api/catalogue/start', NoInput, IndexProgressSchema),
  getCatalogueProgress: route('GET', '/api/catalogue/progress', NoInput, IndexProgressSchema),
  stopCatalogue: route('POST', '/api/catalogue/stop', NoInput, IndexProgressSchema),
  startCollection: route('POST', '/api/listings/collect/start', CollectionOptionsSchema, CollectionProgressSchema),
  getCollectionProgress: route('GET', '/api/listings/collect/progress', NoInput, CollectionProgressSchema),
  stopCollection: route('POST', '/api/listings/collect/stop', NoInput, CollectionProgressSchema),
  collectListings: route('POST', '/api/listings/collect', CollectionOptionsSchema, CollectionReportSchema),

  // M5 Requirements and patterns
  getExtractionStatus: route('GET', '/api/requirements/status', NoInput, ExtractionStatusSchema),
  extractRequirements: route(
    'POST',
    '/api/requirements/extract',
    z.object({ limit: z.number().int().min(1).max(MAX_EXTRACTION_BATCH), skip: z.array(z.uuid()).max(1000) }).strict(),
    ExtractionBatchSchema,
  ),
  getListingRequirements: route(
    'POST',
    '/api/requirements/listing',
    z.object({ listingId: z.uuid() }).strict(),
    z.object({ requirements: ListingRequirementsSchema.nullable() }),
  ),
  getPatternReport: route('POST', '/api/patterns', z.object({ title: z.string().max(160) }).strict(), PatternReportSchema),

  // M5 Analysis (RR-15, RR-16, RR-20)
  getGapAnalysis: route('GET', '/api/analysis', NoInput, GapAnalysisStatusSchema),
  // How the person answers one of the readers' objections: their words, the suggestion, an invented example, or skip. No request is made.
  answerObjection: route('POST', '/api/analysis/objection', z.object({ objectionId: z.string().max(8), mode: z.enum(['mine', 'suggested', 'example', 'skip']), text: z.string().max(300).optional() }).strict(), z.object({ analysis: GapAnalysisSchema })),
  runAnalysisStep: route('POST', '/api/analysis/run', z.object({ step: AnalysisStepSchema, competition: CompetitionSchema.optional(), rival: z.enum(['hired', 'general']).optional(), rivalCompany: z.string().max(160).optional() }).strict(), z.object({ analysis: GapAnalysisSchema, reused: z.boolean() })),

  // M2 Parser view (RR-14)
  getParserView: route('POST', '/api/resume/parser-view', z.object({ resumeId: z.uuid() }).strict(), ParserViewSchema),

  // M6 Investment and what may change (RR-19)
  // M6 Variants: the roadmap (RR-21, RR-22, RR-23)
  getRoadmap: route('GET', '/api/roadmap', NoInput, RoadmapStatusSchema),
  runRoadmapStep: route('POST', '/api/roadmap/run', z.object({ step: RoadmapStepSchema, variantId: z.string().max(40).optional(), lens: LensSchema.optional() }).strict(), z.object({ roadmap: RoadmapSchema, reused: z.boolean() })),
  chooseVariant: route('POST', '/api/roadmap/choose', z.object({ variantId: z.string().max(40).nullable() }).strict(), RoadmapSchema),
  getFocus: route('GET', '/api/focus', NoInput, FocusSchema),
  saveFocus: route('PUT', '/api/focus', z.object({ listingId: z.uuid().nullable() }).strict(), FocusSchema),
  listingMatches: route('POST', '/api/roadmap/listings', z.object({ additionIds: z.array(z.string().max(40)).max(40) }).strict(), ListingMatchesSchema),
  previewVariant: route('POST', '/api/roadmap/preview', z.object({ additionIds: z.array(z.string().max(40)).max(40) }).strict(), VariantPreviewSchema),
  saveCustomVariant: route('POST', '/api/roadmap/custom', z.object({ name: z.string().max(200), additionIds: z.array(z.string().max(40)).max(40) }).strict(), RoadmapSchema),
  removeCustomVariant: route('DELETE', '/api/roadmap/custom', z.object({ variantId: z.string().max(40) }).strict(), RoadmapSchema),
  proposeAlternatives: route('POST', '/api/roadmap/alternatives', z.object({ additionId: z.string().max(40) }).strict(), z.object({ roadmap: RoadmapSchema, added: z.number().int().nonnegative(), rewritten: z.number().int().nonnegative().default(0), reused: z.boolean() })),
  completeMilestone: route('POST', '/api/roadmap/complete', z.object({ additionId: z.string().max(40), line: z.string().max(400) }).strict(), z.object({ roadmap: RoadmapSchema, version: ResumeVersionSchema })),
  exportForMentor: route('GET', '/api/roadmap/mentor-export', NoInput, RoadmapExportSchema),
  exportRoadmap: route('POST', '/api/roadmap/export', z.object({ variantId: z.string().max(40) }).strict(), RoadmapExportSchema),
  // Tailoring a resume to one listing (RR-45)
  tailorResume: route('POST', '/api/tailor', z.object({ listingId: z.uuid() }).strict(), TailoredResumeSchema),
  saveTailoredVersion: route('POST', '/api/tailor/save', z.object({ listingId: z.uuid(), name: z.string().max(200), text: z.string().max(80_000) }).strict(), ResumeVersionSchema),
  // Keeping listings fresh (RR-13)
  assignUnsortedListings: route('POST', '/api/listings/assign', z.object({ to: z.enum(['current', 'earlier']) }).strict(), z.object({ moved: z.number().int().nonnegative() })),
  moveListings: route('POST', '/api/listings/move', z.object({ listingIds: z.array(z.uuid()).min(1).max(20000), to: z.enum(['current', 'earlier']) }).strict(), z.object({ moved: z.number().int().nonnegative() })),
  removeSearchListings: route('POST', '/api/listings/remove-search', z.object({ search: z.string().min(1).max(160) }).strict(), z.object({ removed: z.number().int().nonnegative(), kept: z.number().int().nonnegative() })),
  getListingFreshness: route('GET', '/api/listings/freshness', NoInput, ListingFreshnessSchema),
  saveListingMaxAge: route('PUT', '/api/listings/freshness', z.object({ maxAgeDays: z.number().int() }).strict(), ListingFreshnessSchema),
  tidyListings: route('POST', '/api/listings/tidy', z.object({ duplicates: z.boolean(), old: z.boolean() }).strict(), z.object({ removedDuplicates: z.number().int().nonnegative(), removedOld: z.number().int().nonnegative(), freshness: ListingFreshnessSchema })),
  getInvestmentPlan: route('GET', '/api/plan', NoInput, InvestmentPlanRecordSchema),
  saveInvestmentPlan: route('PUT', '/api/plan', InvestmentPlanSchema, InvestmentPlanRecordSchema),

  // M7 Application kit (RR-41, RR-42)
  // RR-44, RR-43: the browser helper. The pairing route is for the app's own pages; the other two are the only ones the helper may call.
  getHelperPairing: route('POST', '/api/extension/pairing', z.object({ renew: z.boolean().default(false) }).strict(), z.object({ code: z.string() })),
  planFormFill: route('POST', '/api/extension/fill', z.object({ url: z.string().max(2000), fields: z.array(FormFieldSchema).max(300) }).strict(), FormFillPlanSchema),
  saveViewedListing: route('POST', '/api/extension/listing', z.object({ url: z.string().max(2000), title: z.string().max(400), text: z.string().max(200_000) }).strict(), z.object({ saved: z.boolean(), duplicate: z.boolean(), title: z.string(), company: z.string() })),
  // The resume file for the form on a page, and answers typed into the helper, kept for next time. Both are also the helper's.
  getResumeForPage: route('POST', '/api/extension/resume', z.object({ url: z.string().max(2000) }).strict(), z.object({ fileName: z.string(), mime: z.string(), base64: z.string(), what: z.string(), why: z.string() })),
  saveFormAnswers: route('POST', '/api/extension/answers', z.object({ answers: z.array(z.object({ label: z.string().max(400), answer: z.string().max(1500) }).strict()).max(60) }).strict(), z.object({ answers: z.array(FormAnswerSchema) })),
  listFormAnswers: route('GET', '/api/form-answers', NoInput, z.object({ answers: z.array(FormAnswerSchema) })),
  getApplicantDetails: route('GET', '/api/applicant', NoInput, ApplicantDetailsSchema),
  saveApplicantDetails: route('PUT', '/api/applicant', ApplicantDetailsSchema, ApplicantDetailsSchema),
  getKit: route('POST', '/api/kit', z.object({ listingId: z.uuid() }).strict(), ApplicationKitSchema),
  draftKitAnswers: route('POST', '/api/kit/draft', z.object({ listingId: z.uuid() }).strict(), ApplicationKitSchema),
  saveKitAnswers: route(
    'POST',
    '/api/kit/answers',
    z.object({ listingId: z.uuid(), answers: z.array(z.object({ id: KitQuestionIdSchema, answer: z.string().max(MAX_KIT_ANSWER) }).strict()).max(12) }).strict(),
    ApplicationKitSchema,
  ),
  chooseKitResume: route('POST', '/api/kit/resume', z.object({ listingId: z.uuid(), resumeVersionId: z.uuid() }).strict(), ApplicationKitSchema),
  confirmApplied: route(
    'POST',
    '/api/kit/applied',
    z.object({ listingId: z.uuid(), resumeVersionId: z.uuid(), appliedOn: DateOnlySchema.nullable(), arrangement: ArrangementSchema.nullable().default(null) }).strict(),
    z.object({ application: ApplicationSchema, kit: ApplicationKitSchema }),
  ),
} as const;

export type Contract = typeof contract;
export type RouteName = keyof Contract;
export type Input<K extends RouteName> = z.infer<Contract[K]['input']>;
/** What a caller may send: fields with a default can be left out. */
export type ClientInput<K extends RouteName> = z.input<Contract[K]['input']>;
export type Output<K extends RouteName> = z.infer<Contract[K]['output']>;

/** What a shell must implement to serve the contract. */
export type Handlers<Ctx> = {
  [K in RouteName]: (input: Input<K>, ctx: Ctx) => Promise<Output<K>>;
};

export const ApiErrorSchema = z.object({
  error: z.object({ code: z.string().max(60), message: z.string().max(500) }),
});

export class ApiError extends Error {
  readonly code: string;
  readonly status: number;
  constructor(code: string, message: string, status: number) {
    super(message);
    this.name = 'ApiError';
    this.code = code;
    this.status = status;
  }
}

export type Client = { [K in RouteName]: (input: ClientInput<K>) => Promise<Output<K>> };

/** A typed client for the contract. Responses are validated before use. */
export function createClient(baseUrl = '', fetchFn: typeof fetch = fetch): Client {
  const client: Record<string, unknown> = {};
  for (const [name, r] of Object.entries(contract)) {
    client[name] = async (input: unknown) => {
      const hasBody = r.method !== 'GET';
      const res = await fetchFn(baseUrl + r.path, {
        method: r.method,
        headers: hasBody ? { 'content-type': 'application/json' } : undefined,
        body: hasBody ? JSON.stringify(input ?? {}) : undefined,
      });
      const body: unknown = await res.json().catch(() => null);
      if (!res.ok) {
        const parsed = ApiErrorSchema.safeParse(body);
        throw parsed.success
          ? new ApiError(parsed.data.error.code, parsed.data.error.message, res.status)
          : new ApiError('unexpected_response', `Request failed (${res.status}).`, res.status);
      }
      return r.output.parse(body);
    };
  }
  return client as Client;
}
