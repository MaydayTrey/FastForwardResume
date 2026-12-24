import type { Board, Listing, ListingRequirements } from '@ffr/records';
import type { OwnerId } from '../ports.ts';

export interface ListingRepository {
  /** `key` is what duplicates are matched on. */
  create(ownerId: OwnerId, listing: Listing, key: string): Promise<void>;
  findByKey(ownerId: OwnerId, key: string): Promise<Listing | undefined>;
  get(ownerId: OwnerId, id: string): Promise<Listing | undefined>;
  /** Newest first. */
  list(ownerId: OwnerId): Promise<Listing[]>;
  /** Also removes the listing's requirements. */
  delete(ownerId: OwnerId, id: string): Promise<void>;
}

/** The employer job boards the user asked the app to read. */
export interface BoardRepository {
  create(ownerId: OwnerId, board: Board): Promise<void>;
  get(ownerId: OwnerId, id: string): Promise<Board | undefined>;
  /** By company name. */
  list(ownerId: OwnerId): Promise<Board[]>;
  markFetched(ownerId: OwnerId, id: string, at: string): Promise<void>;
  delete(ownerId: OwnerId, id: string): Promise<void>;
}

/** The requirements read from each listing, one record per listing. */
export interface RequirementsRepository {
  save(ownerId: OwnerId, record: ListingRequirements): Promise<void>;
  get(ownerId: OwnerId, listingId: string): Promise<ListingRequirements | undefined>;
  list(ownerId: OwnerId): Promise<ListingRequirements[]>;
}
