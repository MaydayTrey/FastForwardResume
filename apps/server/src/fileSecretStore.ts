import { mkdir, readFile, rename, writeFile } from 'node:fs/promises';
import { dirname } from 'node:path';
import type { SecretStore } from '@ffr/core';

type FileShape = Record<string, Record<string, { value: string; savedAt: string }>>;

/**
 * Keeps secrets in one local JSON file, apart from the database. The file is
 * readable only by the current user where the operating system supports it.
 */
export function createFileSecretStore(filePath: string): SecretStore {
  async function read(): Promise<FileShape> {
    try {
      return JSON.parse(await readFile(filePath, 'utf8')) as FileShape;
    } catch (err) {
      if ((err as NodeJS.ErrnoException).code === 'ENOENT') return {};
      throw err;
    }
  }

  async function write(data: FileShape): Promise<void> {
    await mkdir(dirname(filePath), { recursive: true });
    const temporary = `${filePath}.tmp`;
    await writeFile(temporary, JSON.stringify(data, null, 2), { mode: 0o600 });
    await rename(temporary, filePath);
  }

  return {
    async get(ownerId, name) {
      const entry = (await read())[ownerId]?.[name];
      return entry ? { value: entry.value, savedAt: new Date(entry.savedAt) } : undefined;
    },
    async set(ownerId, name, secret) {
      const data = await read();
      data[ownerId] = { ...data[ownerId], [name]: { value: secret.value, savedAt: secret.savedAt.toISOString() } };
      await write(data);
    },
    async delete(ownerId, name) {
      const data = await read();
      if (data[ownerId]?.[name] === undefined) return;
      delete data[ownerId][name];
      await write(data);
    },
    location: () => filePath,
  };
}
