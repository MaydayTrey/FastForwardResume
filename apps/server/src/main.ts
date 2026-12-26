import { spawn } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { existsSync, readFileSync } from 'node:fs';
import { mkdir } from 'node:fs/promises';
import { createServer } from 'node:http';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { activeOwner, ensureLocalOwner, pairingMatches, readSourceCredentials, recordLaunch, sharedSecrets } from '@ffr/core';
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
import { createAnthropicProvider } from './anthropicProvider.ts';
import { createApp } from './app.ts';
import { createFileSecretStore } from './fileSecretStore.ts';
import { createHttpJson } from './httpJson.ts';
import { createHandlers } from './handlers.ts';
import { createLocalFileStore } from './localFileStore.ts';
import { createTextExtractor } from './textExtractor.ts';

const ROOT = fileURLToPath(new URL('../../..', import.meta.url));
const HOST = '127.0.0.1'; // Never listen on the network.
const PORT = Number(process.env.FFR_PORT ?? 4310);
const DATA_DIRECTORY = resolve(process.env.FFR_DATA_DIR ?? join(ROOT, 'data'));
const STATIC_DIRECTORY = join(ROOT, 'apps', 'web', 'dist');
const URL_TO_OPEN = `http://localhost:${PORT}`;
const DEFAULT_MODEL = 'claude-opus-5-6';

// Developers may keep ANTHROPIC_API_KEY in a .env file at the project root (ignored by git).
const ENV_FILE = join(ROOT, '.env');
if (existsSync(ENV_FILE)) process.loadEnvFile(ENV_FILE);

function openBrowser(url: string): void {
  if (process.env.FFR_NO_OPEN) return;
  const [command, args] =
    process.platform === 'win32'
      ? ['cmd', ['/c', 'start', '', url]]
      : process.platform === 'darwin'
        ? ['open', [url]]
        : ['xdg-open', [url]];
  spawn(command as string, args as string[], { stdio: 'ignore', detached: true })
    .on('error', () => console.log(`Open ${url} in your browser.`))
    .unref();
}

async function isAlreadyRunning(): Promise<boolean> {
  try {
    const res = await fetch(`http://${HOST}:${PORT}/api/status`, { signal: AbortSignal.timeout(1500) });
    return res.ok;
  } catch {
    return false;
  }
}

async function main(): Promise<void> {
  // The embedded database allows one process at a time, so a second start
  // just brings up the one that is already running.
  if (await isAlreadyRunning()) {
    console.log(`FastForwardResume is already running at ${URL_TO_OPEN}`);
    openBrowser(URL_TO_OPEN);
    return;
  }

  await mkdir(DATA_DIRECTORY, { recursive: true });
  const database = await openDatabase(join(DATA_DIRECTORY, 'pg'));
  const clock = () => new Date();
  const settings = createSettingsRepository(database.db);
  const owners = createOwnerRepository(database.db);
  // The first owner is the installation: keys are kept under it whoever is current (RR-52).
  const owner = await ensureLocalOwner(owners, clock, randomUUID);
  await recordLaunch(settings, clock, owner.id);

  // The browser helper pairs with the installation, not with a person.
  const pairing = { settings, clock, installation: owner.id, random: randomUUID };
  const secrets = sharedSecrets(createFileSecretStore(join(DATA_DIRECTORY, 'secrets.json')), owner.id);
  const { version } = JSON.parse(readFileSync(join(ROOT, 'package.json'), 'utf8')) as { version: string };
  const app = createApp({
    handlers: createHandlers({
      owners,
      settings,
      secrets,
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
      http: createHttpJson(join(DATA_DIRECTORY, 'cache'), { credentials: () => readSourceCredentials(secrets, owner.id) }),
      modelCalls: createModelCallRepository(database.db),
      provider: createAnthropicProvider(),
      extractor: createTextExtractor(),
      files: createLocalFileStore(join(DATA_DIRECTORY, 'uploads')),
      clock,
      newId: randomUUID,
      environmentKey: () => process.env.ANTHROPIC_API_KEY,
      model: process.env.FFR_MODEL || DEFAULT_MODEL,
      appVersion: version,
      dataDirectory: DATA_DIRECTORY,
      pairing,
    }),
    helperPaired: (code) => pairingMatches(pairing, code),
    // Each request is for whoever is current.
    context: async () => ({ owner: await activeOwner({ owners, settings }) }),
    allowedHosts: () => [`localhost:${PORT}`, `${HOST}:${PORT}`],
    staticDirectory: STATIC_DIRECTORY,
  });

  const server = createServer((req, res) => void app(req, res));
  server.on('error', (err: NodeJS.ErrnoException) => {
    console.error(
      err.code === 'EADDRINUSE'
        ? `Port ${PORT} is in use by another program. Set FFR_PORT to a free port and start again.`
        : err,
    );
    process.exit(1);
  });
  server.listen(PORT, HOST, () => {
    console.log(`FastForwardResume is running at ${URL_TO_OPEN}`);
    console.log(`Your data is kept in ${DATA_DIRECTORY}`);
    console.log('Press Ctrl+C to stop.');
    openBrowser(URL_TO_OPEN);
  });

  let stopping = false;
  const stop = async () => {
    if (stopping) return;
    stopping = true;
    server.close();
    server.closeAllConnections();
    await database.close();
    process.exit(0);
  };
  process.on('SIGINT', () => void stop());
  process.on('SIGTERM', () => void stop());
}

await main();
