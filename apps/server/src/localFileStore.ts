import { copyFile, mkdir, readFile, rm, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import type { FileStore, ResumeFileReader, SnapshotFiles } from '@ffr/core';

// A stored name is built from an id; only a harmless extension is taken from the upload.
const extensionOf = (fileName: string) => (/\.([A-Za-z0-9]{1,8})$/.exec(fileName)?.[1] ?? 'bin').toLowerCase();

/**
 * Keeps original resume files in a local folder, one sub-folder per owner, and
 * a frozen copy of the file sent with each application under "sent" (RR-38).
 */
export function createLocalFileStore(directory: string): FileStore & SnapshotFiles & ResumeFileReader {
  const original = (ownerId: string, id: string, fileName: string) => join(directory, ownerId, `${id}.${extensionOf(fileName)}`);
  const sent = (ownerId: string, applicationId: string, fileName: string) =>
    join(directory, ownerId, 'sent', `${applicationId}.${extensionOf(fileName)}`);
  return {
    async save(ownerId, id, fileName, bytes) {
      await mkdir(join(directory, ownerId), { recursive: true });
      const path = original(ownerId, id, fileName);
      await writeFile(path, bytes);
      return path;
    },
    async copy(ownerId, resumeId, fileName, applicationId) {
      await mkdir(join(directory, ownerId, 'sent'), { recursive: true });
      const path = sent(ownerId, applicationId, fileName);
      await copyFile(original(ownerId, resumeId, fileName), path);
      return path;
    },
    async read(ownerId, resumeId, fileName) {
      // The path is built from the app's own ids, never from anything a caller sends.
      if (!/^[0-9a-f-]{36}$/i.test(resumeId) || !/^[0-9a-f-]{36}$/i.test(ownerId)) return undefined;
      return readFile(original(ownerId, resumeId, fileName)).then((b) => new Uint8Array(b), () => undefined);
    },
    async remove(ownerId, applicationId, fileName) {
      await rm(sent(ownerId, applicationId, fileName), { force: true });
    },
  };
}
