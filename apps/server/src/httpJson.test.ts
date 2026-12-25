// The fetcher with a fake fetch: no test touches the network.
import { mkdtempSync, readdirSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, describe, expect, it } from 'vitest';
import { createHttpJson } from './httpJson.ts';

const dir = mkdtempSync(join(tmpdir(), 'ffr-http-'));
afterAll(() => rmSync(dir, { recursive: true, force: true }));

interface Call {
  url: string;
  method: string;
  headers: Record<string, string>;
  body: string | undefined;
}

function setup(status: number | number[] = 200, credentials = { usajobs: { email: 'person@example.com', key: 'USAJOBS-SECRET-KEY-000' }, adzuna: { appId: 'adzunaid1', appKey: 'ADZUNA-SECRET-KEY-000' }, brightdata: { token: 'BRIGHT-SECRET-TOKEN-000' } }) {
  const calls: Call[] = [];
  const fakeFetch = (async (input: URL | string, init?: RequestInit) => {
    calls.push({ url: String(input), method: init?.method ?? 'GET', headers: init?.headers as Record<string, string>, body: init?.body as string | undefined });
    return new Response(JSON.stringify({ ok: true }), { status: typeof status === 'number' ? status : (status.shift() ?? 200) });
  }) as typeof fetch;
  const cache = join(dir, String(Math.random()).slice(2));
  return { calls, cache, http: createHttpJson(cache, { fetch: fakeFetch, credentials: async () => credentials, gapMs: 0, workdayGapMs: 0, workdayRetryMs: 0 }) };
}

describe('the feed fetcher', () => {
  it('contacts only the listing sources, over HTTPS', async () => {
    const { http, calls } = setup();
    for (const url of ['https://example.com/x', 'http://api.lever.co/v0/postings/x', 'https://acme.wd5.myworkdayjobs.com.evil.example/x', 'https://myworkdayjobs.com/x', 'https://evil.example/?h=acme.wd5.myworkdayjobs.com']) {
      await expect(http.getJson(url)).rejects.toThrow('not one of the listing sources');
    }
    // On GitHub, only Simplify's two list files are read.
    await expect(http.getJson('https://raw.githubusercontent.com/someone/else/dev/.github/scripts/listings.json')).rejects.toThrow('not one of the listing sources');
    await expect(http.getJson('https://raw.githubusercontent.com/SimplifyJobs/New-Grad-Positions/dev/README.md')).rejects.toThrow('not one of the listing sources');
    expect(calls).toEqual([]);
  });

  it('passes on Bright Data\'s reason for refusing a request, without the key', async () => {
    const fakeFetch = (async () => new Response(JSON.stringify({ validation_errors: ['"filter.filters[2].name" is not allowed'] }), { status: 400 })) as typeof fetch;
    const http = createHttpJson(join(dir, 'why'), { fetch: fakeFetch, credentials: async () => ({ brightdata: { token: 'BRIGHT-SECRET-TOKEN-000' } }), gapMs: 0 });
    const filter = { operator: 'and', filters: [{ name: 'a', operator: '=', value: 'US' }, { name: 'b', operator: '=', value: 'xy' }] };
    const failed = await http.getJson('https://api.brightdata.com/datasets/filter?dataset_id=gd_x&records_limit=25', { dataset_id: 'gd_x', records_limit: 25, filter }, 'never').catch((e: Error) => e.message);
    expect(failed).toMatch(/\(400\): "filter\.filters\[2\]\.name" is not allowed/);
    expect(failed).not.toMatch(/BRIGHT-SECRET/);
  });

  it('never sends a dataset filter without a small limit and a real filter, and keeps a never-store answer off the disk', async () => {
    const { http, calls, cache } = setup();
    const address = 'https://api.brightdata.com/datasets/filter?dataset_id=gd_x';
    const filter = { operator: 'and', filters: [{ name: 'a', operator: '=', value: 'x' }, { name: 'b', operator: '=', value: 'y' }] };
    await expect(http.getJson(address, { dataset_id: 'gd_x', filter: {} }, 'never')).rejects.toThrow(/Nothing was sent/);
    await expect(http.getJson(address, { dataset_id: 'gd_x', filter }, 'never')).rejects.toThrow(/Nothing was sent/);
    await expect(http.getJson(`${address}&records_limit=25`, { dataset_id: 'gd_x', records_limit: 5000, filter }, 'never')).rejects.toThrow(/Nothing was sent/);
    await expect(http.getJson(`${address}&records_limit=25`, { dataset_id: 'gd_x', records_limit: 25, filter: { operator: 'and', filters: [filter.filters[0]] } }, 'never')).rejects.toThrow(/Nothing was sent/);
    expect(calls).toHaveLength(0);
    await http.getJson(`${address}&records_limit=25`, { dataset_id: 'gd_x', records_limit: 25, filter }, 'never');
    expect(calls).toHaveLength(1);
    expect(() => readdirSync(cache)).toThrow();
  });

  it('posts a Workday search and caches it by address and body', async () => {
    const { http, calls } = setup();
    const url = 'https://acme.wd5.myworkdayjobs.com/wday/cxs/acme/Careers/jobs';
    await http.getJson(url, { searchText: 'a' });
    await http.getJson(url, { searchText: 'a' });
    await http.getJson(url, { searchText: 'b' });
    expect(calls.map((c) => [c.method, c.body])).toEqual([['POST', '{"searchText":"a"}'], ['POST', '{"searchText":"b"}']]);
    expect(calls[0]!.headers['user-agent']).toBe('FastForwardResume/0.1 (local job-search app)');
    expect(calls[0]!.headers['content-type']).toBe('application/json');
  });

  it('adds the USAJOBS and Adzuna keys to the request and nowhere else', async () => {
    const { http, calls, cache } = setup();
    await http.getJson('https://data.usajobs.gov/api/Search?Keyword=x');
    await http.getJson('https://api.adzuna.com/v1/api/jobs/us/search/1?what=x');
    expect(calls[0]!.headers).toMatchObject({ 'user-agent': 'person@example.com', 'authorization-key': 'USAJOBS-SECRET-KEY-000' });
    expect(calls[0]!.url).toBe('https://data.usajobs.gov/api/Search?Keyword=x');
    expect(calls[1]!.url).toBe('https://api.adzuna.com/v1/api/jobs/us/search/1?what=x&app_id=adzunaid1&app_key=ADZUNA-SECRET-KEY-000');
    expect(calls[1]!.headers['user-agent']).toBe('FastForwardResume/0.1 (local job-search app)');
    const cached = readdirSync(cache).map((name) => name + readFileSync(join(cache, name), 'utf8')).join('');
    expect(cached).not.toMatch(/SECRET|person@|adzunaid1/);
  });

  it('sends the Bright Data key as a bearer header only, and does not keep a "not ready" answer', async () => {
    const { http, calls, cache } = setup([200, 202, 200]);
    const trigger = 'https://api.brightdata.com/datasets/v3/trigger?dataset_id=x';
    await http.getJson(trigger, { input: [] });
    await http.getJson(trigger, { input: [] });
    expect(calls).toHaveLength(1);
    expect(calls[0]!.headers.authorization).toBe('Bearer BRIGHT-SECRET-TOKEN-000');
    expect(calls[0]!.url).toBe(trigger);
    // 202 means "not ready yet": asking again goes back to the source.
    const snapshot = 'https://api.brightdata.com/datasets/v3/snapshot/sd_1?format=json';
    await http.getJson(snapshot, undefined, 'long');
    await http.getJson(snapshot, undefined, 'long');
    await http.getJson(snapshot, undefined, 'long');
    expect(calls).toHaveLength(3);
    const cached = readdirSync(cache).map((name) => name + readFileSync(join(cache, name), 'utf8')).join('');
    expect(cached).not.toMatch(/BRIGHT-SECRET/);
  });

  it('refuses a keyed source with no key, and keeps keys out of error messages', async () => {
    const none = setup(200, {} as never);
    await expect(none.http.getJson('https://data.usajobs.gov/api/Search?Keyword=x')).rejects.toThrow('No USAJOBS key is saved.');
    await expect(none.http.getJson('https://api.adzuna.com/v1/api/jobs/us/search/1?what=x')).rejects.toThrow('No Adzuna key is saved.');
    expect(none.calls).toEqual([]);
    const refused = setup(401);
    const error = await refused.http.getJson('https://api.adzuna.com/v1/api/jobs/us/search/1?what=x').catch((e: Error) => e.message);
    expect(error).toContain('refused the request (401)');
    expect(error).not.toMatch(/SECRET|adzunaid1/);
  });

  it('leaves a Workday site alone for a while once it says to slow down, and still asks the others', async () => {
    const { http, calls } = setup(429);
    await expect(http.getJson('https://acme.wd5.myworkdayjobs.com/wday/cxs/acme/Careers/jobs', {})).rejects.toThrow('slow down');
    await expect(http.getJson('https://acme.wd5.myworkdayjobs.com/wday/cxs/acme/Careers/jobs', { searchText: 'x' })).rejects.toThrow('wait');
    await expect(http.getJson('https://other.wd1.myworkdayjobs.com/wday/cxs/other/Jobs/jobs', {})).rejects.toThrow('slow down');
    expect(calls).toHaveLength(6);
  });

  it('tries a refused Workday request again before giving up', async () => {
    const { http, calls } = setup([429, 429, 200]);
    expect(await http.getJson('https://acme.wd5.myworkdayjobs.com/wday/cxs/acme/Careers/jobs', {})).toEqual({ ok: true });
    expect(calls).toHaveLength(3);
  });
});
