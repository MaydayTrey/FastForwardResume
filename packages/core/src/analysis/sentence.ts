/**
 * Finds words in a resume's text and widens them to the whole sentence or
 * bullet they sit in. Resume text read from a PDF wraps mid-sentence, so the
 * words are matched whatever the line breaks, and a line break only ends a
 * sentence where the line does not look wrapped.
 */
const BULLET = /^\s*[-•*▪◦·]\s+/;
const WRAP_AT = 60;

const escape = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

/** Where the words are in the text, ignoring case and how the whitespace falls. Undefined when they are not there. */
export function findWords(text: string, words: string): { start: number; end: number } | undefined {
  const tokens = words.trim().split(/\s+/).filter(Boolean);
  if (tokens.length === 0) return undefined;
  const found = new RegExp(tokens.map(escape).join('\\s+'), 'i').exec(text);
  return found ? { start: found.index, end: found.index + found[0].length } : undefined;
}

/** True when the line break after `line` ends what is being said: the line is short, ends a sentence, or the next line starts something new. */
function breaks(line: string, next: string | undefined): boolean {
  return next === undefined || next.trim() === '' || BULLET.test(next) || line.trim() === '' || /[.!?:;]\s*$/.test(line) || line.trim().length < WRAP_AT;
}

/**
 * The whole sentence or bullet around a span: back to the start of its bullet
 * or sentence, forward to its end. The bullet mark itself is left outside.
 */
export function sentenceSpan(text: string, span: { start: number; end: number }): { start: number; end: number } {
  let start = span.start;
  for (;;) {
    const lineStart = text.lastIndexOf('\n', start - 1) + 1;
    const before = text.slice(lineStart, start);
    // A sentence that ended earlier on this line.
    const stop = Math.max(before.lastIndexOf('. '), before.lastIndexOf('! '), before.lastIndexOf('? '));
    if (stop >= 0) {
      start = lineStart + stop + 2;
      break;
    }
    start = lineStart;
    const line = text.slice(lineStart, text.indexOf('\n', lineStart) < 0 ? text.length : text.indexOf('\n', lineStart));
    if (lineStart === 0 || BULLET.test(line)) break;
    const prevStart = text.lastIndexOf('\n', lineStart - 2) + 1;
    const prev = text.slice(prevStart, lineStart - 1);
    if (breaks(prev, line)) break;
    start = lineStart - 1;
  }
  const mark = BULLET.exec(text.slice(start, text.indexOf('\n', start) < 0 ? text.length : text.indexOf('\n', start)));
  if (mark && start + mark[0].length <= span.start) start += mark[0].length;

  let end = span.end;
  for (;;) {
    const lineEnd = text.indexOf('\n', end) < 0 ? text.length : text.indexOf('\n', end);
    const after = /[.!?](?=\s|$)/.exec(text.slice(end > span.end ? end : Math.max(span.end - 1, 0), lineEnd));
    if (after) {
      end = (end > span.end ? end : Math.max(span.end - 1, 0)) + after.index + 1;
      break;
    }
    end = lineEnd;
    if (lineEnd >= text.length) break;
    const lineStart = text.lastIndexOf('\n', lineEnd - 1) + 1;
    const nextEnd = text.indexOf('\n', lineEnd + 1) < 0 ? text.length : text.indexOf('\n', lineEnd + 1);
    if (breaks(text.slice(lineStart, lineEnd), text.slice(lineEnd + 1, nextEnd))) break;
    end = lineEnd + 1;
  }
  return { start, end: Math.max(end, span.end) };
}

/** The whole sentence the words sit in, as one line, or '' when the words are not in the text. */
export function wholeSentence(text: string, words: string): string {
  const at = findWords(text, words);
  if (!at) return '';
  const { start, end } = sentenceSpan(text, at);
  return text.slice(start, end).replace(/\s+/g, ' ').trim();
}
