import { ApplicantDetailsSchema, KIT_QUESTIONS, MAX_KIT_ANSWER } from '@ffr/records';
import type { FormField, FormFillPlan } from '@ffr/records';
import { listingForPage, planFormFill } from './formFill.ts';
import { listFormAnswers } from './formAnswers.ts';
import { normaliseText } from '../resume/resume.ts';
import type { ApplicantDetails, Application, ApplicationKit, ApplicationSource, Arrangement, KitAnswer, KitQuestionId, KitState, Listing } from '@ffr/records';
import { CoreError } from '../errors.ts';
import { MIN_TEXT_TO_READ } from '../listings/requirements.ts';
import type { ListingRepository } from '../listings/ports.ts';
import { runModelTask } from '../model/runModelTask.ts';
import type { ModelDeps } from '../model/runModelTask.ts';
import type { Clock, OwnerId, SettingsRepository } from '../ports.ts';
import type { ProfileRepository, ResumeRepository } from '../resume/ports.ts';
import type { TargetRepository } from '../roles/ports.ts';
import { logApplication } from '../tracker/applications.ts';
import type { TrackerDeps } from '../tracker/applications.ts';
import { localDate } from '../tracker/dates.ts';
import type { ApplicationRepository, ResumeVersionRepository } from '../tracker/ports.ts';
import { draftAnswersTask, MAX_LISTING_TEXT_FOR_ANSWERS } from './draftAnswersTask.ts';
import type { KitRepository, StoredKit } from './ports.ts';

/**
 * RR-41 and RR-42: the application kit. For one listing it gathers what a
 * form asks for, ready to copy, and logs the application when the user says
 * they applied. The user fills in and submits the employer's form themselves.
 */

export interface KitDeps {
  kits: KitRepository;
  listings: ListingRepository;
  resumes: ResumeRepository;
  profiles: ProfileRepository;
  versions: ResumeVersionRepository;
  applications: ApplicationRepository;
  targets: TargetRepository;
  settings: SettingsRepository;
  clock: Clock;
}

// ---- The factual answers the user gives once ----------------------------------

const DETAILS_KEY = 'applicantDetails';
const NO_DETAILS: ApplicantDetails = { authorizedToWork: '', needsSponsorship: '', willingToRelocate: '', availableFrom: '', graduation: '', gpa: '', desiredPay: '' };

export async function getApplicantDetails(deps: Pick<KitDeps, 'settings'>, ownerId: OwnerId): Promise<ApplicantDetails> {
  const stored = ApplicantDetailsSchema.safeParse(await deps.settings.get(ownerId, DETAILS_KEY));
  return stored.success ? stored.data : NO_DETAILS;
}

export async function saveApplicantDetails(deps: Pick<KitDeps, 'settings' | 'clock'>, ownerId: OwnerId, input: ApplicantDetails): Promise<ApplicantDetails> {
  const details = ApplicantDetailsSchema.parse(input);
  await deps.settings.set(ownerId, DETAILS_KEY, details, deps.clock());
  return details;
}

// ---- The kit -------------------------------------------------------------------

const emptyKit = (listingId: string, at: string): StoredKit => ({ listingId, answers: [], answersDraftedAt: null, answersEdited: false, resumeVersionId: null, applicationId: null, updatedAt: at });

async function requireListing(deps: Pick<KitDeps, 'listings'>, ownerId: OwnerId, listingId: string): Promise<Listing> {
  const listing = await deps.listings.get(ownerId, listingId);
  if (!listing) throw new CoreError('not_found', 'That listing was not found.');
  return listing;
}

/** Adzuna allows only the opening lines to be shown, and they are never sent to the model. */
const canDraftFrom = (listing: Listing) => listing.text.length >= MIN_TEXT_TO_READ && listing.source !== 'adzuna';

async function currentProfile(deps: Pick<KitDeps, 'resumes' | 'profiles'>, ownerId: OwnerId) {
  const resume = await deps.resumes.latest(ownerId);
  return resume ? (await deps.profiles.get(ownerId, resume.id))?.data : undefined;
}

export async function getKit(deps: KitDeps, ownerId: OwnerId, listingId: string): Promise<ApplicationKit> {
  const listing = await requireListing(deps, ownerId, listingId);
  const [stored, profile, versions, details] = await Promise.all([
    deps.kits.get(ownerId, listingId),
    currentProfile(deps, ownerId),
    deps.versions.list(ownerId),
    getApplicantDetails(deps, ownerId),
  ]);
  // An application deleted from the tracker no longer counts as applied.
  const application = stored?.applicationId ? await deps.applications.get(ownerId, stored.applicationId) : undefined;
  const chosen = versions.find((v) => v.id === stored?.resumeVersionId) ?? versions[0];
  return {
    listing,
    applyLink: listing.applyLink || listing.link,
    profile: profile ?? null,
    details,
    answers: stored?.answers ?? [],
    answersDraftedAt: stored?.answersDraftedAt ?? null,
    answersEdited: stored?.answersEdited ?? false,
    canDraft: canDraftFrom(listing),
    resumeVersionId: application ? application.resume.versionId : (chosen?.id ?? null),
    versions: versions.map(({ id, name, fileName, milestone }) => ({ id, name, fileName, milestone })),
    applicationId: application?.id ?? null,
    appliedOn: application?.appliedOn ?? null,
  };
}

/**
 * RR-44: the values to place in the form on the page being viewed. The page's
 * listing is found by its address; with none found, only the profile and the
 * saved answers are used. No model, and nothing leaves this computer.
 */
export async function planFillForPage(deps: KitDeps, ownerId: OwnerId, input: { url: string; fields: FormField[] }): Promise<FormFillPlan> {
  const listing = listingForPage(await deps.listings.list(ownerId), input.url);
  const kit = listing ? await getKit(deps, ownerId, listing.id) : null;
  const [profile, details] = kit ? [kit.profile, kit.details] : await Promise.all([currentProfile(deps, ownerId).then((p) => p ?? null), getApplicantDetails(deps, ownerId)]);
  if (!profile) throw new CoreError('analysis_not_ready', 'Upload a resume and build your profile first: the form is filled from it.');
  const version = kit ? kit.versions.find((v) => v.id === kit.resumeVersionId) : undefined;
  return {
    listing: listing ? { id: listing.id, title: listing.title.slice(0, 200), company: listing.company.slice(0, 200) } : null,
    resumeVersion: version?.name ?? null,
    ...planFormFill(kit, input.fields, { profile, details }, new Map((await listFormAnswers(deps, ownerId)).map((a) => [a.key, a.answer]))),
  };
}

/** Reads the original file of an uploaded resume. Implemented by a shell. */
export interface ResumeFileReader {
  read(ownerId: OwnerId, resumeId: string, fileName: string): Promise<Uint8Array | undefined>;
}

export interface ResumeFileForPage {
  /** Null when there is no file to attach; "why" then says so. */
  file: { fileName: string; kind: 'pdf' | 'docx' | 'text'; bytes: Uint8Array } | null;
  /** Which resume it is, in words for the person. */
  what: string;
  why: string;
}

/**
 * RR-44 (the owner's extension, 25 December 2026): the resume file to attach
 * to the form on the page being viewed. It is the file the person uploaded:
 * the one behind the version chosen for the page's listing, or the current
 * resume when no listing matched or none was chosen. A version whose wording
 * was changed in the app (a milestone, a tailored version) has no file of its
 * own, and the uploaded file would be the wrong resume, so nothing is given.
 */
export async function resumeFileForPage(deps: KitDeps & { resumeFiles: ResumeFileReader }, ownerId: OwnerId, url: string): Promise<ResumeFileForPage> {
  const listing = listingForPage(await deps.listings.list(ownerId), url);
  const kit = listing ? await getKit(deps, ownerId, listing.id) : null;
  const version = kit?.resumeVersionId ? await deps.versions.get(ownerId, kit.resumeVersionId) : undefined;
  const resume = version ? await deps.resumes.get(ownerId, version.resumeId) : await deps.resumes.latest(ownerId);
  if (!resume) return { file: null, what: '', why: 'No resume has been uploaded yet.' };
  const what = version ? `the version “${version.name}” chosen for this listing` : 'your current resume';
  if (version && normaliseText(version.text) !== normaliseText(resume.extractedText)) {
    return { file: null, what, why: `“${version.name}” was written in the app, so there is no file of it to attach. Save it as a file from the Resume page and attach it yourself.` };
  }
  const bytes = await deps.resumeFiles.read(ownerId, resume.id, resume.fileName);
  if (!bytes) return { file: null, what, why: 'The uploaded file could not be found on this computer. Attach it yourself.' };
  return { file: { fileName: resume.fileName, kind: resume.kind, bytes }, what, why: '' };
}

/** Which listings have a kit and which have been applied to, for the listing finder. */
export async function listKitStates(deps: Pick<KitDeps, 'kits' | 'applications'>, ownerId: OwnerId): Promise<KitState[]> {
  const [kits, applications] = await Promise.all([deps.kits.list(ownerId), deps.applications.list(ownerId)]);
  const live = new Set(applications.map((a) => a.id));
  return kits.map((kit) => ({
    listingId: kit.listingId,
    hasAnswers: kit.answers.some((a) => a.answer !== ''),
    applicationId: kit.applicationId && live.has(kit.applicationId) ? kit.applicationId : null,
  }));
}

/** RR-41: draft the open answers for this listing. One model call; an unchanged profile and listing reuse the stored result. */
export async function draftKitAnswers(deps: KitDeps, model: ModelDeps, ownerId: OwnerId, listingId: string): Promise<ApplicationKit> {
  const listing = await requireListing(deps, ownerId, listingId);
  if (!canDraftFrom(listing)) {
    throw new CoreError('listing_too_short', 'This listing has too little text to draft answers from. Open the posting and write your own, or paste the full text as a new listing.');
  }
  const profile = await currentProfile(deps, ownerId);
  if (!profile) throw new CoreError('profile_missing', 'Build your profile from your resume first, on the Profile page.');
  const { contact: _contact, ...background } = profile;
  const { output } = await runModelTask(model, ownerId, draftAnswersTask, {
    title: listing.title,
    company: listing.company,
    listingText: listing.text.slice(0, MAX_LISTING_TEXT_FOR_ANSWERS),
    background,
  });
  const at = deps.clock().toISOString();
  const stored = (await deps.kits.get(ownerId, listingId)) ?? emptyKit(listingId, at);
  const answers: KitAnswer[] = KIT_QUESTIONS.map((q) => ({ id: q.id, question: q.question, answer: output[q.id].trim() }));
  await deps.kits.save(ownerId, { ...stored, answers, answersDraftedAt: at, answersEdited: false, updatedAt: at });
  return getKit(deps, ownerId, listingId);
}

/** Keeps the user's own wording of the answers. */
export async function saveKitAnswers(
  deps: KitDeps,
  ownerId: OwnerId,
  input: { listingId: string; answers: { id: KitQuestionId; answer: string }[] },
): Promise<ApplicationKit> {
  await requireListing(deps, ownerId, input.listingId);
  const at = deps.clock().toISOString();
  const stored = (await deps.kits.get(ownerId, input.listingId)) ?? emptyKit(input.listingId, at);
  const given = new Map(input.answers.map((a) => [a.id, a.answer.trim().slice(0, MAX_KIT_ANSWER)]));
  const before = new Map(stored.answers.map((a) => [a.id, a.answer]));
  const answers: KitAnswer[] = KIT_QUESTIONS.map((q) => ({ id: q.id, question: q.question, answer: given.get(q.id) ?? before.get(q.id) ?? '' }));
  const changed = answers.some((a) => a.answer !== (before.get(a.id) ?? ''));
  await deps.kits.save(ownerId, { ...stored, answers, answersEdited: stored.answersEdited || changed, updatedAt: at });
  return getKit(deps, ownerId, input.listingId);
}

/** Records which resume version goes with this listing. */
export async function chooseKitResume(deps: KitDeps, ownerId: OwnerId, input: { listingId: string; resumeVersionId: string }): Promise<ApplicationKit> {
  await requireListing(deps, ownerId, input.listingId);
  if (!(await deps.versions.get(ownerId, input.resumeVersionId))) throw new CoreError('not_found', 'That resume version no longer exists. Choose another.');
  const at = deps.clock().toISOString();
  const stored = (await deps.kits.get(ownerId, input.listingId)) ?? emptyKit(input.listingId, at);
  await deps.kits.save(ownerId, { ...stored, resumeVersionId: input.resumeVersionId, updatedAt: at });
  return getKit(deps, ownerId, input.listingId);
}

const SOURCE_OF: Record<Listing['source'], ApplicationSource> = {
  user: 'other',
  greenhouse: 'company_site',
  lever: 'company_site',
  ashby: 'company_site',
  workday: 'company_site',
  himalayas: 'job_board',
  usajobs: 'job_board',
  adzuna: 'job_board',
  simplify: 'job_board',
  linkedin: 'linkedin',
  indeed: 'indeed',
};

/**
 * RR-42: the user says they applied. The application is logged with the
 * company, position and a copy of the resume filled in from the listing.
 * What the listing does not say is taken from the target.
 */
export async function confirmApplied(
  deps: KitDeps,
  tracker: TrackerDeps,
  ownerId: OwnerId,
  input: { listingId: string; resumeVersionId: string; appliedOn: string | null; arrangement?: Arrangement | null },
): Promise<{ application: Application; kit: ApplicationKit }> {
  const listing = await requireListing(deps, ownerId, input.listingId);
  const at = deps.clock();
  const stored = (await deps.kits.get(ownerId, input.listingId)) ?? emptyKit(input.listingId, at.toISOString());
  if (stored.applicationId && (await deps.applications.get(ownerId, stored.applicationId))) {
    throw new CoreError('already_applied', 'This listing is already logged as applied. Find it on the Applications page.');
  }
  const target = await deps.targets.get(ownerId);
  const link = listing.applyLink || listing.link;
  const application = await logApplication(tracker, ownerId, {
    companyName: listing.company,
    positionTitle: listing.title,
    titleFamily: '',
    level: listing.level ?? target?.level ?? 'entry',
    employmentType: listing.employmentType ?? target?.employmentType ?? 'full_time',
    // The listing's own word comes first; then what the user says; then a guess from the target.
    arrangement: listing.arrangement ?? input.arrangement ?? target?.arrangements[0] ?? 'on_site',
    link: /^https?:\/\/\S+$/i.test(link) ? link : '',
    source: SOURCE_OF[listing.source],
    appliedOn: input.appliedOn ?? localDate(at),
    resumeVersionId: input.resumeVersionId,
    notes: '',
  });
  await deps.kits.save(ownerId, { ...stored, resumeVersionId: input.resumeVersionId, applicationId: application.id, updatedAt: at.toISOString() });
  return { application, kit: await getKit(deps, ownerId, input.listingId) };
}
