import type { ProfileRecord, Resume, ResumeKind } from '@ffr/records';
import type { OwnerId } from '../ports.ts';

/** Turns a resume file into plain text. Implemented by a shell. */
export interface TextExtractor {
  extract(kind: ResumeKind, bytes: Uint8Array): Promise<string>;
}

/** Keeps the original file locally (RR-2). Returns where it was put. */
export interface FileStore {
  save(ownerId: OwnerId, id: string, fileName: string, bytes: Uint8Array): Promise<string>;
}

export interface ResumeRepository {
  create(ownerId: OwnerId, resume: Resume, storedAt: string): Promise<void>;
  get(ownerId: OwnerId, id: string): Promise<Resume | undefined>;
  /** The current resume: the one uploaded, or made current, last. */
  latest(ownerId: OwnerId): Promise<Resume | undefined>;
  makeCurrent(ownerId: OwnerId, id: string, at: string): Promise<void>;
  updateText(ownerId: OwnerId, id: string, text: string, confirmedAt: string): Promise<void>;
}

export interface ProfileRepository {
  get(ownerId: OwnerId, resumeId: string): Promise<ProfileRecord | undefined>;
  save(ownerId: OwnerId, record: ProfileRecord): Promise<void>;
}
