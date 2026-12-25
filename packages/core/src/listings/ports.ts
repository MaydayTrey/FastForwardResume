import type { Board, CatalogueJob, Listing, ListingRequirements } from '@ffr/records';
import type { OwnerId } from '../ports.ts';

export interface ListingRepository {
  /** `key` is what duplicates are matched on. */
  create(ownerId: OwnerId, listing: Listing, key: string): Promise<void>;
  findByKey(ownerId: OwnerId, key: string): Promise<Listing | undefined>;
  get(ownerId: OwnerId, id: string): Promise<Listing | undefined>;
  /** Newest first. */
  list(ownerId: OwnerId): Promise<Listing[]>;
  /** Moves a listing to another search (the target role it belongs to). */
  setSearch(ownerId: OwnerId, id: string, search: string): Promise<void>;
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
  markIndexed(ownerId: OwnerId, id: string, at: string, jobs: number): Promise<void>;
  delete(ownerId: OwnerId, id: string): Promise<void>;
}

/** The requirements read from each listing, one record per listing. */
export interface RequirementsRepository {
  save(ownerId: OwnerId, record: ListingRequirements): Promise<void>;
  get(ownerId: OwnerId, listingId: string): Promise<ListingRequirements | undefined>;
  list(ownerId: OwnerId): Promise<ListingRequirements[]>;
}

/** Every job seen at a company, kept so a new title is matched without asking the company again. */
export interface CatalogueRepository {
  /** Adds jobs or marks known ones as seen at `seenAt`. A known job keeps its first-seen and posted dates. */
  save(ownerId: OwnerId, boardId: string, jobs: CatalogueJob[], seenAt: string): Promise<void>;
  list(ownerId: OwnerId, boardId: string): Promise<CatalogueJob[]>;
  /** Drops jobs not seen since `before`: they have closed. Returns how many remain. */
  removeUnseen(ownerId: OwnerId, boardId: string, before: string): Promise<number>;
}
