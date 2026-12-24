import { ApiError } from '@ffr/contract';

export const when = (iso: string) =>
  new Date(iso).toLocaleString(undefined, { dateStyle: 'medium', timeStyle: 'short' });

export const message = (err: unknown) =>
  err instanceof ApiError ? err.message : 'The app could not be reached. Is it still running?';

/** Reads a chosen file as base64, which is how the API contract carries it. */
export function fileToBase64(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onerror = () => reject(new Error('The file could not be read.'));
    reader.onload = () => resolve(String(reader.result).split(',')[1] ?? '');
    reader.readAsDataURL(file);
  });
}
