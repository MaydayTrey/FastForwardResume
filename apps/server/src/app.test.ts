import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { createServer } from 'node:http';
import type { Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { ApiError, createClient } from '@ffr/contract';
import type { Client } from '@ffr/contract';
import { ensureLocalOwner, pairingMatches, ModelFailure } from '@ffr/core';
import type { ModelRequest } from '@ffr/core';
import {
  createModelCallRepository,
  createOwnerRepository,
  createProfileRepository,
  createResumeRepository,
  createSettingsRepository,
  createTargetRepository,
  createApplicationRepository,
  createBoardRepository,
  createCatalogueRepository,
  createCompanyRepository,
  createRequirementsRepository,
  createKitRepository,
  createListingRepository,
  createPositionRepository,
  createResumeVersionRepository,
  openDatabase,
} from '@ffr/storage';
import type { Database } from '@ffr/storage';
import { createApp } from './app.ts';
import { createFileSecretStore } from './fileSecretStore.ts';
import { createHandlers } from './handlers.ts';
import { createLocalFileStore } from './localFileStore.ts';
import { createTextExtractor } from './textExtractor.ts';

const KEY = 'sk-ant-api03-abcdefghijklmnopqrstuvwxyz-WXYZ';

let server: Server;
let database: Database;
let base: string;
let api: Client;
let dir: string;
let secretsFile: string;
let environmentKey: string | undefined;
/** What the stubbed model returns next; a ModelFailure is thrown. */
let modelReply: unknown;
const modelRequests: ModelRequest[] = [];

beforeAll(async () => {
  dir = mkdtempSync(join(tmpdir(), 'ffr-server-'));
  secretsFile = join(dir, 'secrets.json');
  database = await openDatabase();
  const clock = () => new Date();
  const owner = await ensureLocalOwner(createOwnerRepository(database.db), clock, () => crypto.randomUUID());
  const pairing = { settings: createSettingsRepository(database.db), clock, installation: owner.id, random: () => crypto.randomUUID() };
  let port = 0;
  const app = createApp({
    handlers: createHandlers({
      settings: createSettingsRepository(database.db),
      secrets: createFileSecretStore(secretsFile),
      resumes: createResumeRepository(database.db),
      profiles: createProfileRepository(database.db),
      targets: createTargetRepository(database.db),
      versions: createResumeVersionRepository(database.db),
      companies: createCompanyRepository(database.db),
      positions: createPositionRepository(database.db),
      applications: createApplicationRepository(database.db),
      listings: createListingRepository(database.db),
      boards: createBoardRepository(database.db),
      catalogue: createCatalogueRepository(database.db),
      requirements: createRequirementsRepository(database.db),
      kits: createKitRepository(database.db),
      http: { getJson: async () => { throw new Error('No network in tests.'); } },
      modelCalls: createModelCallRepository(database.db),
      provider: {
        complete: async (request) => {
          modelRequests.push(request);
          if (modelReply instanceof ModelFailure) throw modelReply;
          return { output: modelReply, model: request.model, inputTokens: 10, outputTokens: 5 };
        },
      },
      extractor: createTextExtractor(),
      files: createLocalFileStore(join(dir, 'uploads')),
      clock,
      newId: () => crypto.randomUUID(),
      environmentKey: () => environmentKey,
      model: 'stub-model',
      appVersion: 'test',
      dataDirectory: dir,
      pairing,
    }),
    helperPaired: (code) => pairingMatches(pairing, code),
    context: async () => ({ owner }),
    allowedHosts: () => [`127.0.0.1:${port}`],
  });
  server = createServer((req, res) => void app(req, res));
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  port = (server.address() as AddressInfo).port;
  base = `http://127.0.0.1:${port}`;
  api = createClient(base);
});

afterAll(async () => {
  server.close();
  await database.close();
  rmSync(dir, { recursive: true, force: true });
});

describe('API through the typed contract', () => {
  it('reports status', async () => {
    const status = await api.getStatus({});
    expect(status.appVersion).toBe('test');
    expect(status.launchCount).toBe(0);
  });

  it('acknowledges the privacy notice', async () => {
    const before = await api.getPrivacyNotice({});
    expect(before.acknowledgedAt).toBeNull();
    const after = await api.acknowledgePrivacyNotice({ version: before.version });
    expect(after.acknowledgedAt).not.toBeNull();
  });

  it('saves the API key to the local file and never returns it', async () => {
    const saved = await api.setApiKey({ apiKey: KEY });
    expect(saved).toMatchObject({ configured: true, source: 'saved', hint: 'sk-ant-…WXYZ', storedIn: secretsFile });
    expect(readFileSync(secretsFile, 'utf8')).toContain(KEY);

    for (const path of ['/api/status', '/api/privacy-notice', '/api/settings/api-key']) {
      expect(await (await fetch(base + path)).text()).not.toContain(KEY);
    }

    expect((await api.removeApiKey({})).configured).toBe(false);
    expect(readFileSync(secretsFile, 'utf8')).not.toContain(KEY);
  });

  it('prefers ANTHROPIC_API_KEY from the environment and never returns it', async () => {
    environmentKey = 'sk-ant-api03-environmentKEYenvironmentKEY-ENVV';
    try {
      const status = await api.getApiKeyStatus({});
      expect(status).toMatchObject({ configured: true, source: 'environment', hint: 'sk-ant-…ENVV' });
      expect(JSON.stringify(status)).not.toContain(environmentKey);
    } finally {
      environmentKey = undefined;
    }
    expect((await api.getApiKeyStatus({})).source).toBeNull();
  });

  it('turns a rejected key into a readable error', async () => {
    const error = await api.setApiKey({ apiKey: 'nope' }).catch((err: unknown) => err);
    expect(error).toBeInstanceOf(ApiError);
    expect(error).toMatchObject({ status: 422, code: 'invalid_api_key' });
  });
});

describe('request checks', () => {
  const put = (headers: Record<string, string>, body: string) =>
    fetch(`${base}/api/settings/api-key`, { method: 'PUT', headers, body });

  it('rejects input that does not match the contract', async () => {
    const res = await put({ 'content-type': 'application/json' }, JSON.stringify({ apiKey: KEY, extra: true }));
    expect(res.status).toBe(400);
  });

  it('rejects changes sent from another website', async () => {
    const res = await put(
      { 'content-type': 'application/json', origin: 'https://example.com' },
      JSON.stringify({ apiKey: KEY }),
    );
    expect(res.status).toBe(403);
    expect((await api.getApiKeyStatus({})).configured).toBe(false);
  });

  it('rejects non-JSON bodies, which browsers can send across sites without a preflight', async () => {
    const res = await put({ 'content-type': 'text/plain' }, JSON.stringify({ apiKey: KEY }));
    expect(res.status).toBe(415);
  });

  it('rejects requests addressed to another host name', async () => {
    const { request } = await import('node:http');
    const status = await new Promise<number>((resolve, reject) => {
      request(`${base}/api/status`, { headers: { host: 'evil.example' } }, (res) => resolve(res.statusCode ?? 0))
        .on('error', reject)
        .end();
    });
    expect(status).toBe(403);
  });

  it('lets the browser helper in on its own two routes only, and only with the pairing code', async () => {
    const helper = 'chrome-extension://abcdefghijklmnopabcdefghijklmnop';
    const post = (path: string, headers: Record<string, string>, body: unknown = { url: 'https://example.com/jobs/1', fields: [] }) =>
      fetch(`${base}${path}`, { method: 'POST', headers: { 'content-type': 'application/json', ...headers }, body: JSON.stringify(body) });
    // No code, or a wrong one: refused before anything is read.
    expect((await post('/api/extension/fill', { origin: helper })).status).toBe(403);
    expect((await post('/api/extension/fill', { origin: helper, 'x-ffr-pairing': 'wrong' })).status).toBe(403);
    // The code is shown to the app's own pages only, never to the helper or another site.
    expect((await post('/api/extension/pairing', { origin: helper }, {})).status).toBe(403);
    expect((await post('/api/extension/pairing', { origin: 'https://example.com' }, {})).status).toBe(403);
    const { code } = await api.getHelperPairing({});
    // With the code the helper reaches its route (422 here: no resume has been uploaded to fill from) ...
    const paired = await post('/api/extension/fill', { origin: helper, 'x-ffr-pairing': code });
    expect(paired.status).toBe(422);
    expect(paired.headers.get('access-control-allow-origin')).toBe(helper);
    expect(((await paired.json()) as { error: { code: string } }).error.code).toBe('analysis_not_ready');
    // ... but nothing else, code or not, and another website gets nowhere with it.
    expect((await post('/api/applicant', { origin: helper, 'x-ffr-pairing': code }, {})).status).toBe(403);
    expect((await fetch(`${base}/api/settings/api-key`, { method: 'PUT', headers: { 'content-type': 'application/json', origin: helper, 'x-ffr-pairing': code }, body: JSON.stringify({ apiKey: KEY }) })).status).toBe(403);
    expect((await post('/api/extension/fill', { origin: 'https://example.com', 'x-ffr-pairing': code })).status).toBe(403);
    // The helper's other two routes are let in the same way: answers are kept, and with no resume uploaded there is no file.
    const kept = await post('/api/extension/answers', { origin: helper, 'x-ffr-pairing': code }, { answers: [{ label: 'How did you hear about us?', answer: 'LinkedIn' }] });
    expect(kept.status).toBe(200);
    expect((await api.listFormAnswers({})).answers.map((a) => a.answer)).toEqual(['LinkedIn']);
    const none = await post('/api/extension/resume', { origin: helper, 'x-ffr-pairing': code }, { url: 'https://example.com/jobs/1' });
    expect(await none.json()).toMatchObject({ base64: '', why: 'No resume has been uploaded yet.' });
    expect((await post('/api/extension/resume', { origin: helper }, { url: 'https://example.com/jobs/1' })).status).toBe(403);
    expect((await post('/api/form-answers', { origin: helper, 'x-ffr-pairing': code }, {})).status).toBe(403);
    // A new code ends the old one.
    const renewed = await api.getHelperPairing({ renew: true });
    expect(renewed.code).not.toBe(code);
    expect((await post('/api/extension/fill', { origin: helper, 'x-ffr-pairing': code })).status).toBe(403);
  });

  it('answers unknown API routes with 404', async () => {
    expect((await fetch(`${base}/api/nope`)).status).toBe(404);
  });
});
