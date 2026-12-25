import { LISTING_MAX_AGE_DAYS_DEFAULT } from '@ffr/records';
import type { Listing, ListingFreshness } from '@ffr/records';
import { z } from 'zod';
import { CoreError } from '../errors.ts';
import type { Clock, OwnerId, SettingsRepository } from '../ports.ts';
import { localDate } from '../tracker/dates.ts';
import { companyKey } from '../tracker/naming.ts';
import type { ListingRepository } from './ports.ts';

/**
 * RR-13: keeping the benchmark fresh. A listing older than a set age is
 * flagged, and the same job held twice (found through two sources, so under
 * two links) is found by company, title and place. Both are worked out on
 * read, by rule; nothing is removed until the user asks.
 */

export interface FreshnessDeps {
  listings: ListingRepository;
  settings: SettingsRepository;
  clock: Clock;
  /** Listings the user has started an application kit for; these are never removed. */
  keptListingIds(ownerId: OwnerId): Promise<string[]>;
}

const KEY = 'listingFreshness';
const Stored = z.object({ maxAgeDays: z.number().int().min(7).max(365) });
const DAY = 86_400_000;
const squash = (value: string) => value.toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();
// A feed from the employer says more than a search result about the same job.
const RANK: Record<string, number> = { greenhouse: 3, lever: 3, ashby: 3, workday: 3, usajobs: 3 };

export function findDuplicates(listings: Listing[], kept: Set<string>): ListingFreshness['duplicates'] {
  const groups = new Map<string, Listing[]>();
  for (const l of listings) {
    if (l.company.trim() === '') continue;
    const key = `${companyKey(l.company)}|${squash(l.title)}|${squash(l.location)}`;
    groups.set(key, [...(groups.get(key) ?? []), l]);
  }
  const better = (a: Listing, b: Listing) => Number(kept.has(b.id)) - Number(kept.has(a.id)) || (RANK[b.source] ?? 0) - (RANK[a.source] ?? 0) || b.text.length - a.text.length || a.addedAt.localeCompare(b.addedAt);
  return [...groups.values()]
    .filter((g) => g.length > 1)
    .map((g) => {
      const [keep, ...rest] = [...g].sort(better);
      return { keep: keep!.id, remove: rest.filter((l) => !kept.has(l.id)).map((l) => l.id).slice(0, 50) };
    })
    .filter((g) => g.remove.length > 0);
}

export function ageInDays(listing: Pick<Listing, 'postedOn' | 'addedAt'>, today: string): number {
  const since = listing.postedOn ?? listing.addedAt.slice(0, 10);
  return Math.max(0, Math.round((Date.parse(`${today}T00:00:00Z`) - Date.parse(`${since}T00:00:00Z`)) / DAY));
}

async function maxAge(deps: Pick<FreshnessDeps, 'settings'>, ownerId: OwnerId): Promise<number> {
  const stored = Stored.safeParse(await deps.settings.get(ownerId, KEY));
  return stored.success ? stored.data.maxAgeDays : LISTING_MAX_AGE_DAYS_DEFAULT;
}

export async function getListingFreshness(deps: FreshnessDeps, ownerId: OwnerId): Promise<ListingFreshness> {
  const [listings, maxAgeDays, kept] = await Promise.all([deps.listings.list(ownerId), maxAge(deps, ownerId), deps.keptListingIds(ownerId)]);
  const today = localDate(deps.clock());
  return {
    maxAgeDays,
    old: listings.map((l) => ({ id: l.id, days: ageInDays(l, today) })).filter((l) => l.days > maxAgeDays),
    duplicates: findDuplicates(listings, new Set(kept)),
  };
}

export async function saveListingMaxAge(deps: FreshnessDeps, ownerId: OwnerId, maxAgeDays: number): Promise<ListingFreshness> {
  const parsed = Stored.safeParse({ maxAgeDays });
  if (!parsed.success) throw new CoreError('invalid_settings', 'Give an age between 7 and 365 days.');
  await deps.settings.set(ownerId, KEY, parsed.data, deps.clock());
  return getListingFreshness(deps, ownerId);
}

/** Removes the duplicate copies, the old listings, or both. A listing with an application kit is always kept. */
export async function tidyListings(deps: FreshnessDeps, ownerId: OwnerId, input: { duplicates: boolean; old: boolean }): Promise<{ removedDuplicates: number; removedOld: number; freshness: ListingFreshness }> {
  const [state, kept] = await Promise.all([getListingFreshness(deps, ownerId), deps.keptListingIds(ownerId)]);
  const keep = new Set(kept);
  const gone = new Set<string>();
  let removedDuplicates = 0;
  let removedOld = 0;
  if (input.duplicates) {
    for (const id of state.duplicates.flatMap((g) => g.remove)) {
      if (gone.has(id)) continue;
      await deps.listings.delete(ownerId, id);
      gone.add(id);
      removedDuplicates += 1;
    }
  }
  if (input.old) {
    for (const { id } of state.old) {
      if (gone.has(id) || keep.has(id)) continue;
      await deps.listings.delete(ownerId, id);
      gone.add(id);
      removedOld += 1;
    }
  }
  return { removedDuplicates, removedOld, freshness: await getListingFreshness(deps, ownerId) };
}
