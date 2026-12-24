import type { Handlers } from '@ffr/contract';
import {
  acknowledgePrivacyNotice,
  getApiKeyStatus,
  getLaunchCount,
  getPrivacyNotice,
  removeApiKey,
  setApiKey,
} from '@ffr/core';
import type { ApiKeyStatus, Clock, Owner, PrivacyNotice, SecretStore, SettingsRepository } from '@ffr/core';

export interface RequestContext {
  owner: Owner;
}

export interface Dependencies {
  settings: SettingsRepository;
  secrets: SecretStore;
  clock: Clock;
  /** The value of ANTHROPIC_API_KEY, if set. Overrides a saved key. */
  environmentKey: () => string | undefined;
  appVersion: string;
  dataDirectory: string;
}

const iso = (d: Date | null) => (d ? d.toISOString() : null);

const keyStatus = (s: ApiKeyStatus) => ({ ...s, savedAt: iso(s.savedAt) });
const notice = (n: PrivacyNotice) => ({ ...n, acknowledgedAt: iso(n.acknowledgedAt) });

/** Maps each contract route onto the core. No logic lives here. */
export function createHandlers(deps: Dependencies): Handlers<RequestContext> {
  const { settings, secrets, clock, environmentKey } = deps;
  return {
    getStatus: async (_input, { owner }) => ({
      appVersion: deps.appVersion,
      dataCreatedAt: owner.createdAt.toISOString(),
      dataDirectory: deps.dataDirectory,
      launchCount: await getLaunchCount(settings, owner.id),
    }),
    getPrivacyNotice: async (_input, { owner }) => notice(await getPrivacyNotice(settings, owner.id)),
    acknowledgePrivacyNotice: async ({ version }, { owner }) =>
      notice(await acknowledgePrivacyNotice(settings, clock, owner.id, version)),
    getApiKeyStatus: async (_input, { owner }) => keyStatus(await getApiKeyStatus(secrets, owner.id, environmentKey())),
    setApiKey: async ({ apiKey }, { owner }) => keyStatus(await setApiKey(secrets, clock, owner.id, apiKey, environmentKey())),
    removeApiKey: async (_input, { owner }) => keyStatus(await removeApiKey(secrets, owner.id, environmentKey())),
  };
}
