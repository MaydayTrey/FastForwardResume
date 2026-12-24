import mammoth from 'mammoth';
import { extractText, getDocumentProxy } from 'unpdf';
import type { TextExtractor } from '@ffr/core';

/** Reads resume files on this machine. Nothing is sent anywhere. */
export function createTextExtractor(): TextExtractor {
  return {
    async extract(kind, bytes) {
      if (kind === 'text') return new TextDecoder('utf-8').decode(bytes);
      if (kind === 'docx') {
        const { value } = await mammoth.extractRawText({ buffer: Buffer.from(bytes) });
        return value;
      }
      // unpdf takes ownership of the array it is given, so hand it a copy.
      const pdf = await getDocumentProxy(new Uint8Array(bytes));
      const { text } = await extractText(pdf, { mergePages: false });
      return text.join('\n\n');
    },
  };
}
