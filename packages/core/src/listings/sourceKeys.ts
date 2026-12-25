import type { KeyedSource, SourceKeyStatus } from '@ffr/records';
import { CoreError } from '../errors.ts';
import type { Clock, OwnerId, SecretStore } from '../ports.ts';

/**
 * Keys for the search sites that need one (USAJOBS, Adzuna and Bright Data).
 * Each is the user's own key. They are kept with the model key, apart from the
 * database, and only the shell's fetcher ever reads them back.
 */

const NAMES = {
  usajobsEmail: 'usajobs-email',
  usajobsKey: 'usajobs-key',
  adzunaId: 'adzuna-app-id',
  adzunaKey: 'adzuna-app-key',
  brightdata: 'brightdata-token',
} as const;

const iso = (date: Date | undefined) => (date ? date.toISOString() : null);

export async function getSourceKeyStatus(secrets: SecretStore, ownerId: OwnerId): Promise<SourceKeyStatus> {
  const [usajobs, adzuna, brightdata] = await Promise.all([secrets.get(ownerId, NAMES.usajobsKey), secrets.get(ownerId, NAMES.adzunaKey), secrets.get(ownerId, NAMES.brightdata)]);
  return {
    usajobs: { configured: usajobs !== undefined, savedAt: iso(usajobs?.savedAt) },
    adzuna: { configured: adzuna !== undefined, savedAt: iso(adzuna?.savedAt) },
    brightdata: { configured: brightdata !== undefined, savedAt: iso(brightdata?.savedAt) },
  };
}

const clean = (value: string) => value.trim();
const PRINTABLE = /^[\x21-\x7e]+$/;

/** USAJOBS identifies each caller by the email address the key was issued to. */
export async function setUsajobsKey(secrets: SecretStore, clock: Clock, ownerId: OwnerId, input: { email: string; key: string }): Promise<SourceKeyStatus> {
  const email = clean(input.email);
  const key = clean(input.key);
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) || !PRINTABLE.test(email)) throw new CoreError('invalid_source_key', 'Enter the email address you used when you asked USAJOBS for the key.');
  if (key.length < 16 || !PRINTABLE.test(key)) throw new CoreError('invalid_source_key', 'That does not look like a USAJOBS key.');
  const savedAt = clock();
  await secrets.set(ownerId, NAMES.usajobsEmail, { value: email, savedAt });
  await secrets.set(ownerId, NAMES.usajobsKey, { value: key, savedAt });
  return getSourceKeyStatus(secrets, ownerId);
}

export async function setAdzunaKey(secrets: SecretStore, clock: Clock, ownerId: OwnerId, input: { appId: string; appKey: string }): Promise<SourceKeyStatus> {
  const appId = clean(input.appId);
  const appKey = clean(input.appKey);
  if (!/^[A-Za-z0-9]{4,40}$/.test(appId)) throw new CoreError('invalid_source_key', 'That does not look like an Adzuna application ID.');
  if (!/^[A-Za-z0-9]{16,80}$/.test(appKey)) throw new CoreError('invalid_source_key', 'That does not look like an Adzuna application key.');
  const savedAt = clock();
  await secrets.set(ownerId, NAMES.adzunaId, { value: appId, savedAt });
  await secrets.set(ownerId, NAMES.adzunaKey, { value: appKey, savedAt });
  return getSourceKeyStatus(secrets, ownerId);
}

/** Bright Data gives each account an API key; requests are charged to that account. */
export async function setBrightDataKey(secrets: SecretStore, clock: Clock, ownerId: OwnerId, input: { token: string }): Promise<SourceKeyStatus> {
  const token = clean(input.token);
  if (token.length < 20 || token.length > 200 || !PRINTABLE.test(token)) throw new CoreError('invalid_source_key', 'That does not look like a Bright Data API key.');
  await secrets.set(ownerId, NAMES.brightdata, { value: token, savedAt: clock() });
  return getSourceKeyStatus(secrets, ownerId);
}

export async function removeSourceKey(secrets: SecretStore, ownerId: OwnerId, source: KeyedSource): Promise<SourceKeyStatus> {
  const names = source === 'usajobs' ? [NAMES.usajobsEmail, NAMES.usajobsKey] : source === 'adzuna' ? [NAMES.adzunaId, NAMES.adzunaKey] : [NAMES.brightdata];
  for (const name of names) await secrets.delete(ownerId, name);
  return getSourceKeyStatus(secrets, ownerId);
}

export interface SourceCredentials {
  usajobs?: { email: string; key: string };
  adzuna?: { appId: string; appKey: string };
  brightdata?: { token: string };
}

/** For the shell's fetcher. Never exposed through the API contract. */
export async function readSourceCredentials(secrets: SecretStore, ownerId: OwnerId): Promise<SourceCredentials> {
  const [email, key, appId, appKey, token] = await Promise.all([NAMES.usajobsEmail, NAMES.usajobsKey, NAMES.adzunaId, NAMES.adzunaKey, NAMES.brightdata].map((name) => secrets.get(ownerId, name)));
  return {
    ...(email && key ? { usajobs: { email: email.value, key: key.value } } : {}),
    ...(appId && appKey ? { adzuna: { appId: appId.value, appKey: appKey.value } } : {}),
    ...(token ? { brightdata: { token: token.value } } : {}),
  };
}
