import type { Company, Position, ResumeSnapshot, ResumeVersion, Stage } from '@ffr/records';
import type { ApplicationSource } from '@ffr/records';
import type { OwnerId } from '../ports.ts';

export interface ResumeVersionRepository {
  create(ownerId: OwnerId, version: ResumeVersion): Promise<void>;
  update(ownerId: OwnerId, version: ResumeVersion): Promise<void>;
  get(ownerId: OwnerId, id: string): Promise<ResumeVersion | undefined>;
  /** Newest first. */
  list(ownerId: OwnerId): Promise<ResumeVersion[]>;
  delete(ownerId: OwnerId, id: string): Promise<void>;
}

/** A company as stored: `key` is the normalised name duplicates are matched on. */
export interface StoredCompany extends Company {
  key: string;
}

export interface StoredPosition extends Position {
  key: string;
}

export interface CompanyRepository {
  list(ownerId: OwnerId): Promise<StoredCompany[]>;
  findByKey(ownerId: OwnerId, key: string): Promise<StoredCompany | undefined>;
  create(ownerId: OwnerId, company: StoredCompany, at: string): Promise<void>;
  delete(ownerId: OwnerId, id: string): Promise<void>;
}

export interface PositionRepository {
  list(ownerId: OwnerId): Promise<StoredPosition[]>;
  findByKey(ownerId: OwnerId, companyId: string, key: string): Promise<StoredPosition | undefined>;
  create(ownerId: OwnerId, position: StoredPosition, at: string): Promise<void>;
  moveToCompany(ownerId: OwnerId, id: string, companyId: string): Promise<void>;
  setTitleFamily(ownerId: OwnerId, id: string, titleFamily: string): Promise<void>;
  delete(ownerId: OwnerId, id: string): Promise<void>;
}

/** A stage the user recorded. Automatic ghosting is worked out, never stored. */
export interface StoredStage {
  id: string;
  stage: Stage;
  occurredOn: string;
  note: string;
  createdAt: string;
}

export interface StoredApplication {
  id: string;
  positionId: string;
  link: string;
  source: ApplicationSource;
  appliedOn: string;
  notes: string;
  createdAt: string;
  resume: { versionId: string; versionName: string; fileName: string };
  stages: StoredStage[];
}

export interface ApplicationRepository {
  /** Stores the application, its snapshot and its first stage together. */
  create(
    ownerId: OwnerId,
    application: Omit<StoredApplication, 'resume' | 'stages'>,
    snapshot: ResumeSnapshot,
    applied: StoredStage,
  ): Promise<void>;
  /** Saves corrected details. The applied stage takes the new applied date. */
  update(ownerId: OwnerId, application: Omit<StoredApplication, 'resume' | 'stages' | 'createdAt'>): Promise<void>;
  get(ownerId: OwnerId, id: string): Promise<StoredApplication | undefined>;
  list(ownerId: OwnerId): Promise<StoredApplication[]>;
  delete(ownerId: OwnerId, id: string): Promise<void>;
  addStage(ownerId: OwnerId, applicationId: string, stage: StoredStage): Promise<void>;
  removeStage(ownerId: OwnerId, applicationId: string, stageId: string): Promise<void>;
  getSnapshot(ownerId: OwnerId, applicationId: string): Promise<ResumeSnapshot | undefined>;
  /** Points every application at `fromPositionId` to `toPositionId`. */
  repoint(ownerId: OwnerId, fromPositionId: string, toPositionId: string): Promise<void>;
}

/** Keeps a frozen copy of the resume file sent with an application (RR-38). */
export interface SnapshotFiles {
  /** Copies the original file of an uploaded resume. Returns where the copy was put. */
  copy(ownerId: OwnerId, resumeId: string, fileName: string, applicationId: string): Promise<string>;
  remove(ownerId: OwnerId, applicationId: string, fileName: string): Promise<void>;
}
