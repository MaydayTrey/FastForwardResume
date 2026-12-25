import type { Listing } from '@ffr/records';
import { CoreError } from '../errors.ts';
import type { OwnerId } from '../ports.ts';
import type { TargetRepository } from '../roles/ports.ts';
import type { ListingRepository } from './ports.ts';

/**
 * Listings belong to the search they were collected for: the target role at
 * the time. Patterns, gaps and the roadmap read only the current search, so a
 * new target (or another person's resume) starts from its own listings.
 */
export const searchKey = (search: string) => search.trim().toLowerCase().replace(/\s+/g, ' ');

/** The label given to listings the user sets aside from before searches were tracked. */
export const EARLIER_SEARCH = 'Earlier search';

/** A listing with no search recorded counts for every search until the user sorts it. */
export const inSearch = (listing: Pick<Listing, 'search'>, current: string) => listing.search === '' || current === '' || searchKey(listing.search) === searchKey(current);

interface SearchDeps {
  listings: ListingRepository;
  targets?: TargetRepository;
}

export async function currentSearch(deps: Pick<SearchDeps, 'targets'>, ownerId: OwnerId): Promise<string> {
  return ((await deps.targets?.get(ownerId))?.title ?? '').slice(0, 160);
}

export async function listingsInSearch(deps: SearchDeps, ownerId: OwnerId): Promise<Listing[]> {
  const [listings, current] = await Promise.all([deps.listings.list(ownerId), currentSearch(deps, ownerId)]);
  return listings.filter((l) => inSearch(l, current));
}

/** Sorts the listings that have no search recorded: into the current search, or set aside as an earlier one. */
export async function assignUnsortedListings(deps: SearchDeps, ownerId: OwnerId, to: 'current' | 'earlier'): Promise<{ moved: number }> {
  const current = await currentSearch(deps, ownerId);
  if (to === 'current' && current === '') throw new CoreError('target_missing', 'Set your target role first, on the Target role page.');
  const unsorted = (await deps.listings.list(ownerId)).filter((l) => l.search === '');
  for (const l of unsorted) await deps.listings.setSearch(ownerId, l.id, to === 'current' ? current : EARLIER_SEARCH);
  return { moved: unsorted.length };
}

/** Removes every listing of one search, except those the user has started an application for. The current search is refused. */
export async function removeSearchListings(deps: SearchDeps & { keptListingIds(ownerId: OwnerId): Promise<string[]> }, ownerId: OwnerId, search: string): Promise<{ removed: number; kept: number }> {
  const [listings, current, kept] = await Promise.all([deps.listings.list(ownerId), currentSearch(deps, ownerId), deps.keptListingIds(ownerId)]);
  if (search.trim() === '' || searchKey(search) === searchKey(current)) throw new CoreError('invalid_settings', 'Only the listings of another search can be removed this way.');
  const keep = new Set(kept);
  let removed = 0;
  let held = 0;
  for (const l of listings.filter((x) => searchKey(x.search) === searchKey(search))) {
    if (keep.has(l.id)) { held += 1; continue; }
    await deps.listings.delete(ownerId, l.id);
    removed += 1;
  }
  return { removed, kept: held };
}

/** Moves the listings named into the current search, or sets them aside as an earlier one. Nothing is removed. */
export async function moveListings(deps: SearchDeps, ownerId: OwnerId, input: { listingIds: string[]; to: 'current' | 'earlier' }): Promise<{ moved: number }> {
  const current = await currentSearch(deps, ownerId);
  if (input.to === 'current' && current === '') throw new CoreError('target_missing', 'Set your target role first, on the Target role page.');
  const search = input.to === 'current' ? current : EARLIER_SEARCH;
  const wanted = new Set(input.listingIds);
  const held = (await deps.listings.list(ownerId)).filter((l) => wanted.has(l.id) && searchKey(l.search) !== searchKey(search));
  for (const l of held) await deps.listings.setSearch(ownerId, l.id, search);
  return { moved: held.length };
}
