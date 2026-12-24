import type { Listing } from '@ffr/records';
import type { OwnerId } from '../ports.ts';

export interface ListingRepository {
  /** `key` is what duplicates are matched on. */
  create(ownerId: OwnerId, listing: Listing, key: string): Promise<void>;
  findByKey(ownerId: OwnerId, key: string): Promise<Listing | undefined>;
  get(ownerId: OwnerId, id: string): Promise<Listing | undefined>;
  /** Newest first. */
  list(ownerId: OwnerId): Promise<Listing[]>;
  delete(ownerId: OwnerId, id: string): Promise<void>;
}
