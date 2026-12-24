import { MAX_RESUME_TEXT, ProfileSchema } from '@ffr/records';
import type { Profile, ProfileRecord, Resume, ResumeKind } from '@ffr/records';
import { CoreError } from '../errors.ts';
import { runModelTask } from '../model/runModelTask.ts';
import type { ModelDeps } from '../model/runModelTask.ts';
import type { Clock, OwnerId } from '../ports.ts';
import { extractProfileTask } from './extractProfileTask.ts';
import type { FileStore, ProfileRepository, ResumeRepository, TextExtractor } from './ports.ts';

export const MAX_RESUME_BYTES = 5 * 1024 * 1024;

export interface ResumeDeps {
  resumes: ResumeRepository;
  profiles: ProfileRepository;
  extractor: TextExtractor;
  files: FileStore;
  clock: Clock;
  newId(): string;
}

const startsWith = (bytes: Uint8Array, signature: number[]) => signature.every((b, i) => bytes[i] === b);

/** Decides the file type from its content first and its name second. */
export function detectKind(fileName: string, bytes: Uint8Array): ResumeKind | undefined {
  const extension = fileName.toLowerCase().split('.').pop() ?? '';
  if (startsWith(bytes, [0x25, 0x50, 0x44, 0x46])) return 'pdf'; // %PDF
  if (startsWith(bytes, [0x50, 0x4b, 0x03, 0x04])) return extension === 'docx' ? 'docx' : undefined; // zip
  if (extension === 'txt' || extension === 'text' || extension === 'md') {
    return bytes.includes(0) ? undefined : 'text';
  }
  return undefined;
}

/** Tidies extracted text without changing its content. */
export function normaliseText(raw: string): string {
  return raw
    .replace(/\r\n?/g, '\n')
    .replace(/[\u00a0\t]+/g, ' ')
    .replace(/ +\n/g, '\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

function checkedText(raw: string): string {
  const text = normaliseText(raw);
  if (text.length > MAX_RESUME_TEXT) {
    throw new CoreError('text_too_long', 'That is too much text for a resume. Shorten it and try again.');
  }
  return text;
}

/** RR-2: accept a PDF, DOCX or plain-text resume, keep the original, extract its text. */
export async function uploadResume(
  deps: ResumeDeps,
  ownerId: OwnerId,
  file: { fileName: string; bytes: Uint8Array },
): Promise<Resume> {
  if (file.bytes.length > MAX_RESUME_BYTES) {
    throw new CoreError('file_too_large', 'That file is larger than 5 MB. Resumes are normally far smaller.');
  }
  const kind = detectKind(file.fileName, file.bytes);
  if (!kind) throw new CoreError('unsupported_file', 'Upload a PDF, a Word .docx file or a plain-text file.');

  let raw: string;
  try {
    raw = await deps.extractor.extract(kind, file.bytes);
  } catch {
    throw new CoreError('unsupported_file', 'That file could not be read. It may be damaged or password-protected.');
  }
  const extractedText = checkedText(raw);
  if (extractedText.length < 20) {
    throw new CoreError(
      'no_text_found',
      'No text was found in that file. If it is a scanned image, export a text-based PDF or paste the text into a .txt file.',
    );
  }

  const id = deps.newId();
  const fileName = file.fileName.slice(-255);
  const storedAt = await deps.files.save(ownerId, id, fileName, file.bytes);
  const resume: Resume = { id, fileName, kind, extractedText, textConfirmedAt: null, createdAt: deps.clock().toISOString() };
  await deps.resumes.create(ownerId, resume, storedAt);
  return resume;
}

export function getCurrentResume(deps: Pick<ResumeDeps, 'resumes'>, ownerId: OwnerId): Promise<Resume | undefined> {
  return deps.resumes.latest(ownerId);
}

async function requireResume(deps: Pick<ResumeDeps, 'resumes'>, ownerId: OwnerId, id: string): Promise<Resume> {
  const resume = await deps.resumes.get(ownerId, id);
  if (!resume) throw new CoreError('not_found', 'That resume no longer exists.');
  return resume;
}

/** RR-2: the user confirms the extracted text, correcting it first if they need to. */
export async function confirmResumeText(
  deps: Pick<ResumeDeps, 'resumes' | 'clock'>,
  ownerId: OwnerId,
  resumeId: string,
  text: string,
): Promise<Resume> {
  await requireResume(deps, ownerId, resumeId);
  const confirmed = checkedText(text);
  if (confirmed.length < 20) throw new CoreError('no_text_found', 'The resume text is empty.');
  await deps.resumes.updateText(ownerId, resumeId, confirmed, deps.clock().toISOString());
  return requireResume(deps, ownerId, resumeId);
}

export function getProfile(
  deps: Pick<ResumeDeps, 'profiles'>,
  ownerId: OwnerId,
  resumeId: string,
): Promise<ProfileRecord | undefined> {
  return deps.profiles.get(ownerId, resumeId);
}

/** RR-3: read the confirmed text into a structured profile. One model call, reused if the text is unchanged. */
export async function extractProfile(
  deps: Pick<ResumeDeps, 'resumes' | 'profiles' | 'clock'>,
  model: ModelDeps,
  ownerId: OwnerId,
  resumeId: string,
): Promise<ProfileRecord> {
  const resume = await requireResume(deps, ownerId, resumeId);
  if (!resume.textConfirmedAt) {
    throw new CoreError('text_not_confirmed', 'Confirm the extracted text before building your profile.');
  }
  const { output } = await runModelTask(model, ownerId, extractProfileTask, { resumeText: resume.extractedText });
  const record: ProfileRecord = { resumeId, data: output, origin: 'extracted', updatedAt: deps.clock().toISOString() };
  await deps.profiles.save(ownerId, record);
  return record;
}

/** RR-3: save the user's corrections. */
export async function saveProfile(
  deps: Pick<ResumeDeps, 'resumes' | 'profiles' | 'clock'>,
  ownerId: OwnerId,
  resumeId: string,
  data: Profile,
): Promise<ProfileRecord> {
  await requireResume(deps, ownerId, resumeId);
  const record: ProfileRecord = {
    resumeId,
    data: ProfileSchema.parse(data),
    origin: 'edited',
    updatedAt: deps.clock().toISOString(),
  };
  await deps.profiles.save(ownerId, record);
  return record;
}
