import { createHash } from 'node:crypto';
import { mkdir, readFile, stat, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import type { HttpJson, SourceCredentials } from '@ffr/core';

/**
 * Reads public job feeds politely (RR-10): one request a second to any one
 * host, a plain User-Agent that names the app and nothing about the user, and
 * every answer kept on disk for a day so a board is fetched at most once a day.
 * Only the hosts of the chosen sources are ever contacted. This is also the
 * only place the user's USAJOBS, Adzuna and Bright Data keys are used: they are added to
 * the request here and never reach the cache, an error message or a log.
 */

const ALLOWED_HOSTS = new Set(['boards-api.greenhouse.io', 'api.lever.co', 'api.ashbyhq.com', 'himalayas.app', 'data.usajobs.gov', 'api.adzuna.com', 'api.brightdata.com']);
// A company's Workday careers site, for example intel.wd1.myworkdayjobs.com.
const WORKDAY_HOST = /^[a-z0-9-]+\.wd\d{1,3}\.myworkdayjobs\.com$/;
// Simplify's public lists are files on GitHub; nothing else on that host is read.
const SIMPLIFY_FILE = /^\/SimplifyJobs\/[A-Za-z0-9-]+\/dev\/\.github\/scripts\/listings\.json$/;
const allowed = (host: string, path = '') => ALLOWED_HOSTS.has(host) || WORKDAY_HOST.test(host) || (host === 'raw.githubusercontent.com' && SIMPLIFY_FILE.test(path));
const USER_AGENT = 'FastForwardResume/0.1 (local job-search app)';
const TIMEOUT_MS = 30_000;
const MAX_BYTES = 40 * 1024 * 1024;
const DAY_MS = 24 * 60 * 60 * 1000;
// A page that does not change, such as one job's description, is kept this long.
const LONG_MS = 60 * DAY_MS;
const GAP_MS = 1000;
// Bright Data collects in the background and is asked now and then whether it has finished.
const BRIGHTDATA_GAP_MS = 4000;
// Bright Data's dataset filter charges for every record it returns. A request to it must carry a real
// filter and a small limit, whatever the caller sent; this is the last check before the network.
const FILTER_PATH = '/datasets/filter';
const FILTER_MAX_RECORDS = 25;
function checkFilterRequest(url: URL, body: unknown) {
  const b = (typeof body === 'object' && body !== null ? body : {}) as { records_limit?: unknown; filter?: { filters?: unknown } };
  const limits = [b.records_limit, Number(url.searchParams.get('records_limit'))];
  const conditions = Array.isArray(b.filter?.filters) ? b.filter.filters.length : 0;
  if (limits.some((n) => typeof n !== 'number' || !Number.isInteger(n) || n < 1 || n > FILTER_MAX_RECORDS) || conditions < 2) {
    throw new Error(`A dataset filter request must name at least two conditions and a limit of ${FILTER_MAX_RECORDS} records or fewer. Nothing was sent.`);
  }
}
// Every company's Workday site sits behind one service, so they are paced as
// one host and more slowly than the rest.
const WORKDAY_GAP_MS = 2000;
// Workday answers "slow down" (429) to about half of all requests from a
// program, whatever the pace (measured 24 December 2026 at ten seconds apart).
// So a refused request is tried again after a pause, twice at most, and a site
// that still refuses is then left alone for this long.
const WORKDAY_RETRY_MS = 5000;
const WORKDAY_TRIES = 3;
const WORKDAY_REST_MS = 10 * 60 * 1000;

export function createHttpJson(cacheDirectory: string, options: { ttlMs?: number; fetch?: typeof fetch; credentials?: () => Promise<SourceCredentials>; gapMs?: number; workdayGapMs?: number; workdayRetryMs?: number } = {}): HttpJson {
  const ttl = options.ttlMs ?? DAY_MS;
  const doFetch = options.fetch ?? fetch;
  const nextFree = new Map<string, number>();

  const workdayGap = options.workdayGapMs ?? WORKDAY_GAP_MS;
  const restsUntil = new Map<string, number>();

  const pace = async (key: string, gap: number) => {
    const now = Date.now();
    const at = Math.max(now, nextFree.get(key) ?? 0);
    nextFree.set(key, at + gap);
    if (at > now) await new Promise((resolve) => setTimeout(resolve, at - now));
  };

  return {
    async getJson(address, body, keep = 'day') {
      const url = new URL(address);
      if (url.protocol !== 'https:' || !allowed(url.hostname, url.pathname)) throw new Error('That address is not one of the listing sources.');
      if (url.hostname === 'api.brightdata.com' && url.pathname === FILTER_PATH) checkFilterRequest(url, body);
      const payload = body === undefined ? undefined : JSON.stringify(body);

      // The cache is keyed by the request as the core wrote it, before any key is added.
      const file = join(cacheDirectory, `${createHash('sha256').update(payload === undefined ? address : `${address}\n${payload}`).digest('hex')}.json`);
      try {
        const maxAge = keep === 'fresh' ? 0 : keep === 'long' ? Math.max(ttl, LONG_MS) : ttl;
        if (keep !== 'never' && Date.now() - (await stat(file)).mtimeMs < maxAge) return JSON.parse(await readFile(file, 'utf8')) as unknown;
      } catch {
        // Not cached, or the cached copy is unreadable: fetch it.
      }

      const headers: Record<string, string> = { accept: 'application/json', 'user-agent': USER_AGENT };
      if (payload !== undefined) headers['content-type'] = 'application/json';
      if (url.hostname === 'data.usajobs.gov') {
        const key = (await options.credentials?.())?.usajobs;
        if (!key) throw new Error('No USAJOBS key is saved.');
        // USAJOBS identifies the caller by the email address its key was issued to.
        headers['user-agent'] = key.email;
        headers['authorization-key'] = key.key;
      }
      if (url.hostname === 'api.adzuna.com') {
        const key = (await options.credentials?.())?.adzuna;
        if (!key) throw new Error('No Adzuna key is saved.');
        url.searchParams.set('app_id', key.appId);
        url.searchParams.set('app_key', key.appKey);
      }

      if (url.hostname === 'api.brightdata.com') {
        const key = (await options.credentials?.())?.brightdata;
        if (!key) throw new Error('No Bright Data key is saved.');
        headers.authorization = `Bearer ${key.token}`;
      }

      const workday = WORKDAY_HOST.test(url.hostname);
      if (workday && Date.now() < (restsUntil.get(url.hostname) ?? 0)) throw new Error('This Workday site asked the app to wait a few minutes ago, so it was not asked again yet. Collect again later.');
      let response: Response;
      for (let attempt = 1; ; attempt += 1) {
        await (workday ? pace('workday', workdayGap) : pace(url.hostname, options.gapMs ?? (url.hostname === 'api.brightdata.com' ? BRIGHTDATA_GAP_MS : GAP_MS)));
        try {
          response = await doFetch(url, { method: payload === undefined ? 'GET' : 'POST', body: payload, headers, redirect: 'error', signal: AbortSignal.timeout(TIMEOUT_MS) });
        } catch (err) {
          throw new Error(err instanceof Error && err.name === 'TimeoutError' ? 'The source did not answer in time.' : 'The source could not be reached.');
        }
        if (!(workday && response.status === 429 && attempt < WORKDAY_TRIES)) break;
        await new Promise((resolve) => setTimeout(resolve, options.workdayRetryMs ?? WORKDAY_RETRY_MS));
      }
      if (response.status === 402) throw new Error('The source says the account does not have enough balance for this request (402).');
      if (response.status === 401 || response.status === 403) throw new Error(`The source refused the request (${response.status}). If it needs a key, check the key you saved.`);
      if (response.status === 404) throw new Error('Not found (404). The company name in the address may be wrong.');
      if (response.status === 429 && workday) {
        restsUntil.set(url.hostname, Date.now() + WORKDAY_REST_MS);
        throw new Error('This Workday site asked the app to slow down (429) three times in a row. Workday often refuses programs; collect again later.');
      }
      if (response.status === 429) throw new Error('The source asked us to slow down (429). Try again later.');
      if (!response.ok) {
        // Bright Data says what was wrong with a request; that text names fields, never the key.
        let why = '';
        if (url.hostname === 'api.brightdata.com') {
          try {
            const said: unknown = JSON.parse((await response.text()).slice(0, 4000));
            const o = typeof said === 'object' && said !== null ? (said as Record<string, unknown>) : {};
            const parts = Array.isArray(o.validation_errors) ? o.validation_errors : [o.error, o.message];
            why = parts.filter((p): p is string => typeof p === 'string').join('; ').slice(0, 400);
          } catch {
            why = '';
          }
        }
        throw new Error(`The source answered with an error (${response.status})${why ? `: ${why}` : '.'}`);
      }
      const text = await response.text();
      if (text.length > MAX_BYTES) throw new Error('The source sent more data than this app accepts.');
      let json: unknown;
      try {
        json = JSON.parse(text);
      } catch {
        throw new Error('The source did not send data this app can read.');
      }
      // "Accepted, not ready yet" (202) is not the answer, so it is not kept.
      if (response.status !== 202 && keep !== 'never') {
        await mkdir(cacheDirectory, { recursive: true });
        await writeFile(file, text, 'utf8');
      }
      return json;
    },
  };
}
