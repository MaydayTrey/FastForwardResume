import { describe, expect, it } from 'vitest';
import type { Listing, Target } from '@ffr/records';
import { memoryListings } from '../testing.ts';
import type { TargetRepository } from '../roles/ports.ts';
import { getPatternReport } from './requirements.ts';
import { assignUnsortedListings, EARLIER_SEARCH, inSearch, listingsInSearch, moveListings, removeSearchListings } from './searches.ts';

const OWNER = '00000000-0000-4000-8000-000000000001';
const listing = (title: string, search: string): Listing => ({ id: crypto.randomUUID(), title, company: `${title} Co`, link: '', location: '', arrangement: null, text: 'x'.repeat(300), origin: 'collected', sourceFileName: '', source: 'greenhouse', applyLink: '', postedOn: null, level: null, employmentType: null, addedAt: '2026-12-24T10:00:00.000Z', search });

function setup(title: string) {
  const listings = memoryListings();
  let current = title;
  const targets = { get: async () => (current === '' ? undefined : ({ title: current } as Target)) } as unknown as TargetRepository;
  return { deps: { listings, targets, keptListingIds: async () => [] as string[] }, listings, retarget: (t: string) => void (current = t) };
}

describe('listings belong to the search they were collected for', () => {
  it('counts a listing for its own search only, ignoring case and spacing, and an unsorted one for every search', () => {
    expect(inSearch({ search: 'Data Engineer Intern' }, ' data  engineer intern ')).toBe(true);
    expect(inSearch({ search: 'Data Engineer Intern' }, 'Sales Engineer Intern')).toBe(false);
    expect(inSearch({ search: '' }, 'Sales Engineer Intern')).toBe(true);
  });

  it('reads only the current target role\'s listings, and its patterns', async () => {
    const { deps, listings, retarget } = setup('Data Engineer Intern');
    const mine = listing('Data Engineer Intern', 'Data Engineer Intern');
    const theirs = listing('Sales Engineer Intern', 'Sales Engineer Intern');
    await listings.create(OWNER, mine, 'a');
    await listings.create(OWNER, theirs, 'b');
    expect((await listingsInSearch(deps, OWNER)).map((l) => l.id)).toEqual([mine.id]);
    retarget('Sales Engineer Intern');
    expect((await listingsInSearch(deps, OWNER)).map((l) => l.id)).toEqual([theirs.id]);
    const requirements = { list: async () => [mine, theirs].map((l) => ({ listingId: l.id, requirements: [{ kind: 'skill' as const, name: l.title, importance: 'required' as const }], minYearsExperience: null, extractedAt: l.addedAt })) };
    const report = await getPatternReport({ ...deps, requirements } as never, OWNER, '');
    expect(report.sampleSize).toBe(1);
  });

  it('moves chosen listings out of this search and back, removing nothing', async () => {
    const { deps, listings } = setup('Sales Engineer Intern');
    const wrong = listing('Data Analyst Intern', 'Sales Engineer Intern');
    const right = listing('Sales Engineer Intern', 'Sales Engineer Intern');
    await listings.create(OWNER, wrong, 'a');
    await listings.create(OWNER, right, 'b');
    expect(await moveListings(deps, OWNER, { listingIds: [wrong.id, crypto.randomUUID()], to: 'earlier' })).toEqual({ moved: 1 });
    expect((await listingsInSearch(deps, OWNER)).map((l) => l.id)).toEqual([right.id]);
    expect(await listings.list(OWNER)).toHaveLength(2);
    expect(await moveListings(deps, OWNER, { listingIds: [wrong.id, right.id], to: 'current' })).toEqual({ moved: 1 });
    expect(await listingsInSearch(deps, OWNER)).toHaveLength(2);
  });

  it('sorts unsorted listings into this search or sets them aside, and removes another search but never this one or a started application', async () => {
    const { deps, listings } = setup('Sales Engineer Intern');
    const old = [listing('Data Engineer Intern', ''), listing('Analytics Intern', '')];
    for (const [i, l] of old.entries()) await listings.create(OWNER, l, `k${i}`);
    expect(await listingsInSearch(deps, OWNER)).toHaveLength(2);
    expect(await assignUnsortedListings(deps, OWNER, 'earlier')).toEqual({ moved: 2 });
    expect(await listingsInSearch(deps, OWNER)).toHaveLength(0);
    expect((await listings.list(OWNER)).every((l) => l.search === EARLIER_SEARCH)).toBe(true);

    await expect(removeSearchListings(deps, OWNER, 'sales engineer intern')).rejects.toMatchObject({ code: 'invalid_settings' });
    const kept = { ...deps, keptListingIds: async () => [old[0]!.id] };
    expect(await removeSearchListings(kept, OWNER, EARLIER_SEARCH)).toEqual({ removed: 1, kept: 1 });
    expect((await listings.list(OWNER)).map((l) => l.id)).toEqual([old[0]!.id]);
  });
});
