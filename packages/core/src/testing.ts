// In-memory stand-ins for the ports, for tests in any package.
import type { Owner, OwnerRepository, SecretStore, SettingsRepository, StoredSecret } from './ports.ts';

export function memoryOwners(): OwnerRepository {
  const owners: Owner[] = [];
  return {
    findFirst: async () => owners[0],
    create: async (owner) => void owners.push(owner),
  };
}

export function memorySettings(): SettingsRepository {
  const values = new Map<string, unknown>();
  return {
    get: async (ownerId, key) => values.get(`${ownerId}/${key}`),
    set: async (ownerId, key, value) => void values.set(`${ownerId}/${key}`, value),
  };
}

export function memorySecrets(): SecretStore {
  const values = new Map<string, StoredSecret>();
  return {
    get: async (ownerId, name) => values.get(`${ownerId}/${name}`),
    set: async (ownerId, name, secret) => void values.set(`${ownerId}/${name}`, secret),
    delete: async (ownerId, name) => void values.delete(`${ownerId}/${name}`),
    location: () => 'memory',
  };
}
