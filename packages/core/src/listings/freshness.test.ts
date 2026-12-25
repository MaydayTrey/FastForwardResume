import { describe, expect, it } from 'vitest';
import type { Listing } from '@ffr/records';
import { unverifiedIn } from '../resume/tailor.ts';
import { ageInDays, findDuplicates } from './freshness.ts';

const listing = (over: Partial<Listing>): Listing => ({ id: crypto.randomUUID(), title: 'Data Engineer Intern', company: 'Globex', link: '', location: 'Austin, TX', arrangement: null, text: 'x'.repeat(300), origin: 'collected', sourceFileName: '', source: 'linkedin', applyLink: '', postedOn: null, level: null, employmentType: null, addedAt: '2026-12-01T10:00:00.000Z', ...over } as Listing);

describe('ageInDays', () => {
  it('counts from the day posted, or collected when that is not known', () => {
    expect(ageInDays({ postedOn: '2026-11-01', addedAt: '2026-12-20T10:00:00.000Z' }, '2026-12-24')).toBe(53);
    expect(ageInDays({ postedOn: null, addedAt: '2026-12-20T10:00:00.000Z' }, '2026-12-24')).toBe(4);
  });
});

describe('findDuplicates', () => {
  it('keeps the employer feed over a search result, never removes a listing with a kit, and leaves other places alone', () => {
    const feed = listing({ source: 'greenhouse', text: 'x'.repeat(250) });
    const search = listing({ company: 'Globex Inc.', text: 'x'.repeat(900) });
    const elsewhere = listing({ location: 'Denver, CO' });
    expect(findDuplicates([search, feed, elsewhere], new Set())).toEqual([{ keep: feed.id, remove: [search.id] }]);
    expect(findDuplicates([search, feed], new Set([search.id]))).toEqual([{ keep: search.id, remove: [feed.id] }]);
    expect(findDuplicates([search, feed], new Set([search.id, feed.id]))).toEqual([]);
  });
});

describe('unverifiedIn', () => {
  it('lists numbers and names the original does not contain', () => {
    expect(unverifiedIn('Built dashboards in SQL and Snowflake for 40 managers, up 45%.', 'Built SQL dashboards used by 40 account managers.')).toEqual(['Snowflake', '45%']);
  });
});
