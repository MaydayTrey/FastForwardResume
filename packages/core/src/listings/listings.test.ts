import { describe, expect, it } from 'vitest';
import type { ListingInput } from '@ffr/records';
import { memoryListings, plainTextExtractor } from '../testing.ts';
import { addListing, deleteListing, draftListingFromFile, draftListingFromText, importListings, listListings } from './intake.ts';
import { guessListing, htmlToText, parseBatch, parseCsv } from './parse.ts';

const OWNER = 'owner-1';
const bytes = (text: string) => new TextEncoder().encode(text);
const PASTED = `Data Analyst Intern
Acme Analytics
Austin, TX (Hybrid)

About the role
You will clean data, write SQL and build dashboards for the operations team.
Apply at https://jobs.example.com/acme/123?utm_source=x

Requirements: SQL, Excel, a degree in progress.`;

function setup() {
  let n = 0;
  return {
    listings: memoryListings(),
    extractor: plainTextExtractor,
    clock: () => new Date('2026-12-24T12:00:00.000Z'),
    newId: () => `00000000-0000-4000-8000-${String(++n).padStart(12, '0')}`,
  };
}
const input = (over: Partial<ListingInput> = {}): ListingInput => ({ title: 'Data Analyst', company: 'Acme', link: 'https://example.com/jobs/1', location: '', arrangement: null, text: 'Analyse data and report findings.', origin: 'pasted', sourceFileName: '', ...over });

describe('reading a listing (RR-9)', () => {
  it('suggests title, company, link and arrangement from pasted text', () => {
    expect(draftListingFromText(PASTED)).toMatchObject({
      title: 'Data Analyst Intern',
      company: 'Acme Analytics',
      link: 'https://jobs.example.com/acme/123?utm_source=x',
      arrangement: 'hybrid',
      origin: 'pasted',
    });
  });

  it.each([
    ['Senior Analyst at Globex\nWe are hiring.', 'Senior Analyst', 'Globex'],
    ['Reporting Analyst - Hooli\nRemote', 'Reporting Analyst', 'Hooli'],
    ['Job Title: BI Developer\nCompany: Initech LLC\nLocation: Dallas, TX', 'BI Developer', 'Initech LLC'],
    ['Operations Analyst\nThis role supports the finance team in closing the books each month.', 'Operations Analyst', ''],
  ])('reads %j', (text, title, company) => {
    expect(guessListing(text)).toMatchObject({ title, company });
  });

  it('refuses text too short to be a listing', () => {
    expect(() => draftListingFromText('  hi ')).toThrowError(expect.objectContaining({ code: 'no_text_found' }));
  });

  it('reads a saved web page, dropping scripts and markup', async () => {
    const html = `<html><head><title>Data Engineer | Wonka | Careers</title><style>p{color:red}</style></head><body><script>track()</script><h1>Data Engineer</h1><p>Build pipelines &amp; models. Fully remote.</p><ul><li>Python</li><li>SQL</li></ul><a href="https://wonka.example/jobs/9">Apply</a></body></html>`;
    const draft = await draftListingFromFile(setup(), { fileName: 'wonka.html', bytes: bytes(html) });
    expect(draft).toMatchObject({ title: 'Data Engineer', company: 'Wonka', arrangement: 'remote', origin: 'file', sourceFileName: 'wonka.html' });
    expect(draft.text).toContain('Build pipelines & models.');
    expect(draft.text).toContain('- Python');
    expect(draft.text).not.toMatch(/track\(\)|color:red|<p>/);
    expect(htmlToText('caf&#233; &lt;b&gt; &unknown;').text).toBe('café <b> &unknown;');
  });

  it('reads a saved text file and refuses other files', async () => {
    const deps = setup();
    expect(await draftListingFromFile(deps, { fileName: 'job.txt', bytes: bytes(PASTED) })).toMatchObject({ title: 'Data Analyst Intern', origin: 'file' });
    await expect(draftListingFromFile(deps, { fileName: 'photo.png', bytes: new Uint8Array([0x89, 0x50, 0x4e, 0x47]) })).rejects.toMatchObject({ code: 'unsupported_file' });
    await expect(draftListingFromFile(deps, { fileName: 'jobs.csv', bytes: bytes('title,company\na,b') })).rejects.toMatchObject({ code: 'unsupported_file' });
  });
});

describe('saving listings (RR-9)', () => {
  it('stores a checked listing with title, company and link', async () => {
    const deps = setup();
    const listing = await addListing(deps, OWNER, input());
    expect(listing).toMatchObject({ title: 'Data Analyst', company: 'Acme', link: 'https://example.com/jobs/1', origin: 'pasted', addedAt: '2026-12-24T12:00:00.000Z' });
    expect(await listListings(deps, OWNER)).toEqual([listing]);
    expect(await listListings(deps, 'someone-else')).toEqual([]);
  });

  it('refuses the same listing twice, by link or by content', async () => {
    const deps = setup();
    await addListing(deps, OWNER, input());
    await expect(addListing(deps, OWNER, input({ title: 'Other title', link: 'https://EXAMPLE.com/jobs/1/?ref=abc' }))).rejects.toMatchObject({ code: 'duplicate_listing' });
    await addListing(deps, OWNER, input({ link: '' }));
    await expect(addListing(deps, OWNER, input({ link: '', company: 'ACME, Inc.' }))).rejects.toMatchObject({ code: 'duplicate_listing' });
    await addListing(deps, OWNER, input({ link: '', title: 'Senior Data Analyst' }));
    expect(await listListings(deps, OWNER)).toHaveLength(3);
  });

  it('refuses a listing with no title or an unsafe link', async () => {
    const deps = setup();
    await expect(addListing(deps, OWNER, input({ title: ' ' }))).rejects.toThrow();
    await expect(addListing(deps, OWNER, input({ link: 'javascript:alert(1)' }))).rejects.toThrow();
  });

  it('deletes a listing', async () => {
    const deps = setup();
    const listing = await addListing(deps, OWNER, input());
    await expect(deleteListing(deps, 'someone-else', listing.id)).rejects.toMatchObject({ code: 'not_found' });
    await deleteListing(deps, OWNER, listing.id);
    expect(await listListings(deps, OWNER)).toEqual([]);
  });
});

describe('importing a batch file (RR-9)', () => {
  const CSV = `Job Title,Company,URL,Location,Description
Data Analyst,Acme,https://example.com/1,"Austin, TX","Write SQL, build ""dashboards"".
Hybrid schedule."
Business Analyst,Globex,https://example.com/2,Remote,Gather requirements
,Initech,https://example.com/3,,No title here
Reporting Analyst,,https://example.com/4,,No company
BI Analyst,Hooli,not-a-link,,Bad link
Data Analyst,Acme,https://example.com/1,,Same link again
`;

  it('turns every usable CSV row into a listing and reports the rest', async () => {
    const deps = setup();
    const result = await importListings(deps, OWNER, { fileName: 'jobs.csv', bytes: bytes(CSV) });
    expect(result.added.map((l) => [l.title, l.company, l.link, l.arrangement])).toEqual([
      ['Data Analyst', 'Acme', 'https://example.com/1', 'hybrid'],
      ['Business Analyst', 'Globex', 'https://example.com/2', null],
    ]);
    expect(result.added[0]).toMatchObject({ location: 'Austin, TX', origin: 'batch', sourceFileName: 'jobs.csv' });
    expect(result.added[0]!.text).toBe('Write SQL, build "dashboards".\nHybrid schedule.');
    expect(result.duplicates).toBe(1);
    expect(result.skipped).toEqual([
      { row: 3, reason: 'No job title.' },
      { row: 4, reason: 'No company.' },
      { row: 5, reason: 'The link is not a web address.' },
    ]);
    // Importing the same file again adds nothing.
    const again = await importListings(deps, OWNER, { fileName: 'jobs.csv', bytes: bytes(CSV) });
    expect(again).toMatchObject({ added: [], duplicates: 3 });
  });

  it('reads JSON arrays, wrapped lists and JSON lines', async () => {
    const deps = setup();
    const json = JSON.stringify({ jobs: [{ title: 'Data Analyst', company_name: 'Acme', url: 'https://example.com/a', remote: true, description: 'SQL' }, { position: 'Analyst II', employer: 'Globex', href: 'https://example.com/b', workplace_type: 'On-site' }] });
    const fromJson = await importListings(deps, OWNER, { fileName: 'export.json', bytes: bytes(json) });
    expect(fromJson.added.map((l) => [l.title, l.company, l.arrangement])).toEqual([['Data Analyst', 'Acme', 'remote'], ['Analyst II', 'Globex', 'on_site']]);
    const lines = '{"title":"BI Analyst","company":"Hooli","link":"https://example.com/c"}\n{"title":"Ops Analyst","company":"Wonka"}\n';
    expect((await importListings(deps, OWNER, { fileName: 'more.jsonl', bytes: bytes(lines) })).added).toHaveLength(2);
    expect(await listListings(deps, OWNER)).toHaveLength(4);
  });

  it('explains files it cannot use', async () => {
    const deps = setup();
    const run = (fileName: string, content: string) => importListings(deps, OWNER, { fileName, bytes: bytes(content) });
    await expect(run('jobs.json', '{not json')).rejects.toMatchObject({ code: 'invalid_listing', message: 'That file is not valid JSON.' });
    await expect(run('jobs.json', '{"a":1}')).rejects.toMatchObject({ code: 'invalid_listing' });
    await expect(run('jobs.csv', 'title,company')).rejects.toMatchObject({ code: 'invalid_listing' });
    await expect(run('jobs.xlsx', 'x')).rejects.toMatchObject({ code: 'invalid_listing' });
    await expect(run('jobs.csv', '')).rejects.toMatchObject({ code: 'invalid_listing' });
    const many = 'title,company\n' + Array.from({ length: 501 }, (_, i) => `T${i},C`).join('\n');
    await expect(run('jobs.csv', many)).rejects.toMatchObject({ code: 'invalid_listing' });
    expect(parseBatch('x.json', '[1, null, []]').map((r) => r.fields.title)).toEqual(['', '', '']);
  });

  it('parses CSV with quotes, commas and blank lines', () => {
    expect(parseCsv('\uFEFFa,b\r\n"x, y","say ""hi"""\n\n1,\n')).toEqual([['a', 'b'], ['x, y', 'say "hi"'], ['1', '']]);
  });
});
