import { MAX_RESUME_TEXT, MAX_VERSION_NAME } from '@ffr/records';
import type { Resume, ResumeVersion } from '@ffr/records';
import { CoreError } from '../errors.ts';
import type { Clock, OwnerId } from '../ports.ts';
import type { ResumeRepository } from '../resume/ports.ts';
import { normaliseText } from '../resume/resume.ts';
import type { ResumeVersionRepository } from './ports.ts';

export interface VersionDeps {
  versions: ResumeVersionRepository;
  resumes: ResumeRepository;
  clock: Clock;
  newId(): string;
}

async function checkedName(deps: VersionDeps, ownerId: OwnerId, raw: string, exceptId?: string): Promise<string> {
  const name = raw.trim().replace(/\s+/g, ' ');
  if (name.length === 0 || name.length > MAX_VERSION_NAME) {
    throw new CoreError('invalid_name', `Give the version a name of up to ${MAX_VERSION_NAME} characters.`);
  }
  const taken = (await deps.versions.list(ownerId)).some(
    (v) => v.id !== exceptId && v.name.toLowerCase() === name.toLowerCase(),
  );
  if (taken) throw new CoreError('duplicate_name', `You already have a version called "${name}". Choose another name.`);
  return name;
}

export function listVersions(deps: Pick<VersionDeps, 'versions'>, ownerId: OwnerId): Promise<ResumeVersion[]> {
  return deps.versions.list(ownerId);
}

/** RR-26: keep the confirmed text of an uploaded resume as a named version. */
export async function createVersion(
  deps: VersionDeps,
  ownerId: OwnerId,
  input: { resumeId: string; name: string; milestone: string },
): Promise<ResumeVersion> {
  const resume = await deps.resumes.get(ownerId, input.resumeId);
  if (!resume) throw new CoreError('not_found', 'That resume no longer exists.');
  if (!resume.textConfirmedAt) {
    throw new CoreError('text_not_confirmed', 'Confirm the extracted text before saving it as a version.');
  }
  const now = deps.clock().toISOString();
  const version: ResumeVersion = {
    id: deps.newId(),
    name: await checkedName(deps, ownerId, input.name),
    resumeId: resume.id,
    fileName: resume.fileName,
    kind: resume.kind,
    text: resume.extractedText,
    milestone: input.milestone.trim().slice(0, 160),
    createdAt: now,
    updatedAt: now,
  };
  await deps.versions.create(ownerId, version);
  return version;
}

/**
 * A version whose text is not the uploaded file's: a milestone recorded as done
 * (RR-24) or a resume tailored to a listing (RR-45). A name already taken gets a number.
 */
export async function createVersionFromText(
  deps: VersionDeps,
  ownerId: OwnerId,
  input: { resumeId: string; name: string; milestone: string; text: string; numberIfTaken?: boolean },
): Promise<ResumeVersion> {
  const resume = await deps.resumes.get(ownerId, input.resumeId);
  if (!resume) throw new CoreError('not_found', 'That resume no longer exists.');
  const text = normaliseText(input.text);
  if (text.length < 20) throw new CoreError('no_text_found', 'The resume text is empty.');
  if (text.length > MAX_RESUME_TEXT) throw new CoreError('text_too_long', 'That is too much text for a resume. Shorten it and try again.');
  let name = input.name.trim().replace(/\s+/g, ' ').slice(0, MAX_VERSION_NAME);
  if (input.numberIfTaken) {
    const taken = new Set((await deps.versions.list(ownerId)).map((v) => v.name.toLowerCase()));
    const base = name.slice(0, MAX_VERSION_NAME - 5);
    for (let n = 2; taken.has(name.toLowerCase()) && n < 100; n++) name = `${base} (${n})`;
  }
  const now = deps.clock().toISOString();
  const version: ResumeVersion = { id: deps.newId(), name: await checkedName(deps, ownerId, name), resumeId: resume.id, fileName: resume.fileName, kind: resume.kind, text, milestone: input.milestone.trim().slice(0, 160), createdAt: now, updatedAt: now };
  await deps.versions.create(ownerId, version);
  return version;
}

/** RR-26: rename a version or correct its text. Snapshots already taken are not affected (RR-38). */
export async function updateVersion(
  deps: VersionDeps,
  ownerId: OwnerId,
  input: { id: string; name: string; milestone: string; text: string },
): Promise<ResumeVersion> {
  const existing = await deps.versions.get(ownerId, input.id);
  if (!existing) throw new CoreError('not_found', 'That resume version no longer exists.');
  const text = normaliseText(input.text);
  if (text.length < 20) throw new CoreError('no_text_found', 'The resume text is empty.');
  if (text.length > MAX_RESUME_TEXT) {
    throw new CoreError('text_too_long', 'That is too much text for a resume. Shorten it and try again.');
  }
  const version: ResumeVersion = {
    ...existing,
    name: await checkedName(deps, ownerId, input.name, existing.id),
    milestone: input.milestone.trim().slice(0, 160),
    text,
    updatedAt: deps.clock().toISOString(),
  };
  await deps.versions.update(ownerId, version);
  return version;
}

/**
 * Goes back to the resume a version was saved from: it becomes the current
 * resume again, with its confirmed text and its own profile as they were left.
 * Nothing is copied or re-read, and no other resume is changed.
 */
export async function useVersionResume(deps: VersionDeps, ownerId: OwnerId, versionId: string): Promise<Resume> {
  const version = await deps.versions.get(ownerId, versionId);
  if (!version) throw new CoreError('not_found', 'That resume version no longer exists.');
  const resume = await deps.resumes.get(ownerId, version.resumeId);
  if (!resume) throw new CoreError('not_found', 'The resume that version was saved from no longer exists.');
  await deps.resumes.makeCurrent(ownerId, resume.id, deps.clock().toISOString());
  return resume;
}

/**
 * Removes a saved version. Applications already logged keep their own copy of
 * what was sent (RR-38), and the uploaded file is not touched.
 */
export async function deleteVersion(deps: VersionDeps, ownerId: OwnerId, versionId: string): Promise<void> {
  if (!(await deps.versions.get(ownerId, versionId))) throw new CoreError('not_found', 'That resume version no longer exists.');
  await deps.versions.delete(ownerId, versionId);
}
