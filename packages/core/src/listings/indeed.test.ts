import { describe, expect, it } from 'vitest';
import { listingKey } from './intake.ts';
import { indeedJobKey, indeedSearch, indeedTriggerUrl, readIndeed } from './sources.ts';

describe('Indeed postings through Bright Data', () => {
  it('caps the search for each title and for the whole request', () => {
    const body = indeedSearch(['Business Development Representative', 'Sales Development Representative'], { location: '' }, false, 50) as { input: Record<string, string>[]; limit_per_input: number };
    expect(body.limit_per_input).toBe(50);
    expect(body.input).toHaveLength(2);
    expect(body.input[0]).toMatchObject({ country: 'US', domain: 'indeed.com', keyword_search: 'Business Development Representative', location: 'United States', date_posted: '' });
    expect(indeedTriggerUrl(2, 50)).toContain('limit_multiple_results=100');
    expect((indeedSearch(['x'], { location: '' }, true, 9999) as { limit_per_input: number }).limit_per_input).toBe(250);
    expect((indeedSearch(['x'], { location: 'Austin, TX' }, true) as { input: Record<string, string>[] }).input[0]).toMatchObject({ location: 'Austin, TX', date_posted: 'Last 7 days' });
  });

  it('reads postings, rebuilds the address from the job key, and leaves out closed and failed ones', () => {
    const rows = readIndeed([
      { jobid: 'a4d97fa27223cc84', job_title: 'Business Development  Representative', company_name: 'Globex', location: 'Austin, TX', description_text: 'Call prospects. '.repeat(30), url: 'https://www.indeed.com/viewjob?jk=a4d97fa27223cc84&from=serp', job_type: 'Full-time', country: 'US', date_posted_parsed: '2026-12-20T00:00:00.000Z', salary_formatted: '$50,000 a year' },
      { jobid: 'b4d97fa27223cc85', job_title: 'Closed', company_name: 'Globex', url: 'https://www.indeed.com/viewjob?jk=b4d97fa27223cc85', is_expired: true },
      { error: 'not found' },
    ])!;
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({ source: 'indeed', title: 'Business Development Representative', company: 'Globex', link: 'https://www.indeed.com/viewjob?jk=a4d97fa27223cc84', us: 'yes', employmentType: 'full_time', postedOn: '2026-12-20' });
    expect(JSON.stringify(rows[0])).not.toContain('50,000');
    expect(readIndeed({ status: 'building' })).toBeNull();
  });

  it('tells two Indeed jobs apart, though their addresses differ only after the question mark', () => {
    expect(indeedJobKey('https://www.indeed.com/viewjob?jk=a4d97fa27223cc84')).toBe('a4d97fa27223cc84');
    const key = (jk: string) => listingKey({ title: 't', company: 'c', text: '', link: `https://www.indeed.com/viewjob?jk=${jk}` });
    expect(key('a4d97fa27223cc84')).not.toBe(key('b4d97fa27223cc85'));
    expect(key('a4d97fa27223cc84')).toBe(listingKey({ title: 't', company: 'c', text: '', link: 'https://www.indeed.com/viewjob?from=x&jk=a4d97fa27223cc84' }));
  });
});
