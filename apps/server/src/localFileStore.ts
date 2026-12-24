import { mkdir, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import type { FileStore } from '@ffr/core';

/** Keeps original resume files in a local folder, one sub-folder per owner. */
export function createLocalFileStore(directory: string): FileStore {
  return {
    async save(ownerId, id, fileName, bytes) {
      const folder = join(directory, ownerId);
      await mkdir(folder, { recursive: true });
      // The stored name is built from the id; only a harmless extension is taken from the upload.
      const extension = (/\.([A-Za-z0-9]{1,8})$/.exec(fileName)?.[1] ?? 'bin').toLowerCase();
      const path = join(folder, `${id}.${extension}`);
      await writeFile(path, bytes);
      return path;
    },
  };
}
