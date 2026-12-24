import { CoreError } from './errors.ts';
import type { Clock, OwnerId, SecretStore } from './ports.ts';

const SECRET_NAME = 'model-provider-api-key';
const KEY_PATTERN = /^sk-ant-[A-Za-z0-9_-]{20,}$/;

/** Where the key in use comes from. An environment key always wins over a saved one. */
export type ApiKeySource = 'environment' | 'saved';

export interface ApiKeyStatus {
  configured: boolean;
  source: ApiKeySource | null;
  /** Masked. The key itself never leaves the core through this type. */
  hint: string | null;
  savedAt: Date | null;
  storedIn: string;
}

function mask(key: string): string {
  return `sk-ant-…${key.slice(-4)}`;
}

const present = (key: string | undefined) => (key && key.trim() !== '' ? key.trim() : undefined);

/**
 * `environmentKey` is the value of ANTHROPIC_API_KEY, if the shell found one.
 * It is for developers and hosted shells; most users save a key in the app.
 */
export async function getApiKeyStatus(
  secrets: SecretStore,
  ownerId: OwnerId,
  environmentKey?: string,
): Promise<ApiKeyStatus> {
  const fromEnvironment = present(environmentKey);
  if (fromEnvironment) {
    return { configured: true, source: 'environment', hint: mask(fromEnvironment), savedAt: null, storedIn: secrets.location() };
  }
  const stored = await secrets.get(ownerId, SECRET_NAME);
  return {
    configured: stored !== undefined,
    source: stored ? 'saved' : null,
    hint: stored ? mask(stored.value) : null,
    savedAt: stored ? stored.savedAt : null,
    storedIn: secrets.location(),
  };
}

/**
 * Stores the key after a format check. Whether the provider accepts it is
 * only known when the first model call is made.
 */
export async function setApiKey(
  secrets: SecretStore,
  clock: Clock,
  ownerId: OwnerId,
  rawKey: string,
  environmentKey?: string,
): Promise<ApiKeyStatus> {
  const key = rawKey.trim();
  if (!KEY_PATTERN.test(key)) {
    throw new CoreError(
      'invalid_api_key',
      'That does not look like an Anthropic API key. Keys start with "sk-ant-".',
    );
  }
  await secrets.set(ownerId, SECRET_NAME, { value: key, savedAt: clock() });
  return getApiKeyStatus(secrets, ownerId, environmentKey);
}

export async function removeApiKey(
  secrets: SecretStore,
  ownerId: OwnerId,
  environmentKey?: string,
): Promise<ApiKeyStatus> {
  await secrets.delete(ownerId, SECRET_NAME);
  return getApiKeyStatus(secrets, ownerId, environmentKey);
}

/** For the model-call layer. Never exposed through the API contract. */
export async function readApiKey(
  secrets: SecretStore,
  ownerId: OwnerId,
  environmentKey?: string,
): Promise<string | undefined> {
  return present(environmentKey) ?? (await secrets.get(ownerId, SECRET_NAME))?.value;
}
