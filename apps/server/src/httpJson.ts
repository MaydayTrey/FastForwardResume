import { createHash } from 'node:crypto';
import { mkdir, readFile, stat, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import type { HttpJson } from '@ffr/core';

/**
 * Reads public job feeds politely (RR-10): one request a second to any one
 * host, a plain User-Agent that names the app and nothing about the user, and
 * every answer kept on disk for a day so a board is fetched at most once a day.
 * Only the hosts of the chosen sources are ever contacted.
 */

const ALLOWED_HOSTS = new Set(['boards-api.greenhouse.io', 'api.lever.co', 'api.ashbyhq.com', 'himalayas.app']);
const USER_AGENT = 'FastForwardResume/0.1 (local job-search app)';
const TIMEOUT_MS = 30_000;
const MAX_BYTES = 40 * 1024 * 1024;
const DAY_MS = 24 * 60 * 60 * 1000;
const GAP_MS = 1000;

export function createHttpJson(cacheDirectory: string, options: { ttlMs?: number; fetch?: typeof fetch } = {}): HttpJson {
  const ttl = options.ttlMs ?? DAY_MS;
  const doFetch = options.fetch ?? fetch;
  const nextFree = new Map<string, number>();

  const pace = async (host: string) => {
    const now = Date.now();
    const at = Math.max(now, nextFree.get(host) ?? 0);
    nextFree.set(host, at + GAP_MS);
    if (at > now) await new Promise((resolve) => setTimeout(resolve, at - now));
  };

  return {
    async getJson(address) {
      const url = new URL(address);
      if (url.protocol !== 'https:' || !ALLOWED_HOSTS.has(url.hostname)) throw new Error('That address is not one of the listing sources.');

      const file = join(cacheDirectory, `${createHash('sha256').update(address).digest('hex')}.json`);
      try {
        if (Date.now() - (await stat(file)).mtimeMs < ttl) return JSON.parse(await readFile(file, 'utf8')) as unknown;
      } catch {
        // Not cached, or the cached copy is unreadable: fetch it.
      }

      await pace(url.hostname);
      let response: Response;
      try {
        response = await doFetch(url, { headers: { accept: 'application/json', 'user-agent': USER_AGENT }, redirect: 'error', signal: AbortSignal.timeout(TIMEOUT_MS) });
      } catch (err) {
        throw new Error(err instanceof Error && err.name === 'TimeoutError' ? 'The source did not answer in time.' : 'The source could not be reached.');
      }
      if (response.status === 404) throw new Error('Not found (404). The company name in the address may be wrong.');
      if (response.status === 429) throw new Error('The source asked us to slow down (429). Try again later.');
      if (!response.ok) throw new Error(`The source answered with an error (${response.status}).`);
      const body = await response.text();
      if (body.length > MAX_BYTES) throw new Error('The source sent more data than this app accepts.');
      let json: unknown;
      try {
        json = JSON.parse(body);
      } catch {
        throw new Error('The source did not send data this app can read.');
      }
      await mkdir(cacheDirectory, { recursive: true });
      await writeFile(file, body, 'utf8');
      return json;
    },
  };
}
