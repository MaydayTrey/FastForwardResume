import type { KitAnswer } from '@ffr/records';
import type { OwnerId } from '../ports.ts';

/** What is kept for one listing's application kit. */
export interface StoredKit {
  listingId: string;
  answers: KitAnswer[];
  answersDraftedAt: string | null;
  answersEdited: boolean;
  /** The resume version the user chose to attach. Null to use the newest. */
  resumeVersionId: string | null;
  /** The application logged from this kit. */
  applicationId: string | null;
  updatedAt: string;
}

/** One kit per listing. Removed with the listing. */
export interface KitRepository {
  get(ownerId: OwnerId, listingId: string): Promise<StoredKit | undefined>;
  save(ownerId: OwnerId, kit: StoredKit): Promise<void>;
  list(ownerId: OwnerId): Promise<StoredKit[]>;
}
