/** Reading listings out of pasted text and files (RR-9). Pure functions, no model. */
import type { Arrangement } from '@ffr/records';

const ENTITIES: Record<string, string> = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ', '#39': "'" };

/** Turns a saved web page into readable text. */
export function htmlToText(html: string): { title: string; text: string } {
  const title = /<title[^>]*>([\s\S]*?)<\/title>/i.exec(html)?.[1] ?? '';
  const decode = (value: string) =>
    value
      .replace(/&(#x?[0-9a-f]+|[a-z]+);/gi, (whole, name: string) => {
        const key = name.toLowerCase();
        if (ENTITIES[key] !== undefined) return ENTITIES[key];
        if (key.startsWith('#')) {
          const code = key[1] === 'x' ? parseInt(key.slice(2), 16) : parseInt(key.slice(1), 10);
          return Number.isFinite(code) && code > 0 && code < 0x110000 ? String.fromCodePoint(code) : ' ';
        }
        return whole;
      });
  const text = decode(
    html
      .replace(/<!--[\s\S]*?-->/g, ' ')
      .replace(/<(script|style|noscript|svg|head|nav|footer)\b[\s\S]*?<\/\1>/gi, ' ')
      .replace(/<(br|\/p|\/div|\/li|\/h[1-6]|\/tr|\/section)\s*\/?>/gi, '\n')
      .replace(/<li[^>]*>/gi, '\n- ')
      .replace(/<[^>]+>/g, ' '),
  );
  return { title: decode(title).replace(/\s+/g, ' ').trim(), text };
}

const LABEL = (names: string) => new RegExp(`^\\s*(?:${names})\\s*[:\\-\\u2013]\\s*(.+)$`, 'im');
const clip = (value: string, max: number) => value.replace(/\s+/g, ' ').trim().slice(0, max);

export function guessArrangement(text: string): Arrangement | null {
  if (/\bhybrid\b/i.test(text)) return 'hybrid';
  if (/\b(fully |100% )?remote\b|\bwork from home\b/i.test(text)) return 'remote';
  if (/\bon[- ]?site\b|\bin[- ]office\b|\bin[- ]person\b/i.test(text)) return 'on_site';
  return null;
}

/**
 * A first reading of a listing's title, company, link and arrangement. It is
 * a suggestion for the user to check, never saved as it stands.
 */
export function guessListing(text: string, pageTitle = ''): {
  title: string;
  company: string;
  link: string;
  location: string;
  arrangement: Arrangement | null;
} {
  const lines = text.split('\n').map((l) => l.trim()).filter((l) => l !== '');
  const headline = pageTitle || lines[0] || '';
  let title = LABEL('job title|title|position|role').exec(text)?.[1] ?? '';
  let company = LABEL('company|employer|organi[sz]ation').exec(text)?.[1] ?? '';

  if (title === '') {
    // "Data Analyst at Acme", "Data Analyst - Acme", "Data Analyst | Acme | Careers"
    const at = /^(.{2,100}?)\s+at\s+(.{1,80})$/i.exec(headline);
    const parts = headline.split(/\s+[|\u2013\u2014-]\s+/);
    if (at) {
      title = at[1]!;
      if (company === '') company = at[2]!;
    } else if (parts.length >= 2) {
      title = parts[0]!;
      if (company === '') company = parts[1]!;
    } else {
      title = headline;
    }
  }
  if (company === '') {
    // Copied listings usually put the employer on the line under the title.
    const second = lines[lines[0] === headline || pageTitle === '' ? 1 : 0] ?? '';
    if (second.length <= 60 && !/[.!?:]$/.test(second) && !/^https?:/i.test(second)) company = second;
  }
  return {
    title: clip(title, 160),
    company: clip(company, 160),
    link: (/https?:\/\/[^\s<>"')\]]+/i.exec(text)?.[0] ?? '').slice(0, 600),
    location: clip(LABEL('location|based in').exec(text)?.[1] ?? '', 160),
    arrangement: guessArrangement(text),
  };
}

/** A small CSV reader: quoted cells, doubled quotes and line breaks inside quotes. */
export function parseCsv(input: string): string[][] {
  const text = input.replace(/^\uFEFF/, '');
  const rows: string[][] = [];
  let row: string[] = [];
  let cell = '';
  let quoted = false;
  for (let i = 0; i < text.length; i++) {
    const c = text[i]!;
    if (quoted) {
      if (c !== '"') cell += c;
      else if (text[i + 1] === '"') {
        cell += '"';
        i++;
      } else quoted = false;
    } else if (c === '"' && cell === '') quoted = true;
    else if (c === ',') {
      row.push(cell);
      cell = '';
    } else if (c === '\n' || c === '\r') {
      if (c === '\r' && text[i + 1] === '\n') i++;
      row.push(cell);
      cell = '';
      rows.push(row);
      row = [];
    } else cell += c;
  }
  if (cell !== '' || row.length > 0) {
    row.push(cell);
    rows.push(row);
  }
  return rows.filter((r) => r.some((c) => c.trim() !== ''));
}

export interface BatchRow {
  /** The row's number in the file, counting the first listing as 1. */
  row: number;
  fields: Record<'title' | 'company' | 'link' | 'location' | 'arrangement' | 'text', string>;
}

const COLUMNS: Record<keyof BatchRow['fields'], string[]> = {
  title: ['title', 'job title', 'jobtitle', 'job_title', 'position', 'role', 'name'],
  company: ['company', 'company name', 'company_name', 'companyname', 'employer', 'organization', 'organisation'],
  link: ['link', 'url', 'apply url', 'apply_url', 'applyurl', 'job url', 'job_url', 'href'],
  location: ['location', 'city', 'place'],
  arrangement: ['arrangement', 'work arrangement', 'workplace', 'workplace type', 'workplace_type', 'remote'],
  text: ['text', 'description', 'job description', 'job_description', 'body', 'content', 'details'],
};

function pick(record: Record<string, unknown>): BatchRow['fields'] {
  const byName = new Map(Object.entries(record).map(([k, v]) => [k.trim().toLowerCase(), v]));
  const fields = {} as BatchRow['fields'];
  for (const [field, names] of Object.entries(COLUMNS) as [keyof BatchRow['fields'], string[]][]) {
    const value = names.map((n) => byName.get(n)).find((v) => v !== undefined && v !== null && v !== '');
    fields[field] = typeof value === 'string' ? value : value === undefined || typeof value === 'object' ? '' : String(value);
  }
  return fields;
}

/**
 * Reads a batch file of many listings: CSV with a header row, a JSON array
 * (or an object holding one under "listings", "jobs", "results" or "data"),
 * or one JSON object per line. Throws a plain Error with a message for the user.
 */
export function parseBatch(fileName: string, content: string): BatchRow[] {
  const extension = fileName.toLowerCase().split('.').pop() ?? '';
  const trimmed = content.replace(/^\uFEFF/, '').trim();
  if (trimmed === '') throw new Error('That file is empty.');
  let records: unknown[];
  if (extension === 'csv') {
    const [header, ...rows] = parseCsv(trimmed);
    if (!header || rows.length === 0) throw new Error('The CSV file needs a header row and at least one listing.');
    records = rows.map((cells) => Object.fromEntries(header.map((name, i) => [name, cells[i] ?? ''])));
  } else if (extension === 'jsonl' || extension === 'ndjson') {
    records = trimmed.split('\n').filter((l) => l.trim() !== '').map((line, i) => {
      try {
        return JSON.parse(line) as unknown;
      } catch {
        throw new Error(`Line ${i + 1} is not valid JSON.`);
      }
    });
  } else if (extension === 'json') {
    let parsed: unknown;
    try {
      parsed = JSON.parse(trimmed);
    } catch {
      throw new Error('That file is not valid JSON.');
    }
    const holder = parsed as Record<string, unknown>;
    const list = Array.isArray(parsed)
      ? parsed
      : ['listings', 'jobs', 'results', 'data'].map((k) => holder?.[k]).find((v) => Array.isArray(v));
    if (!Array.isArray(list)) throw new Error('The JSON file must hold a list of listings.');
    records = list;
  } else {
    throw new Error('A batch file must be .csv, .json or .jsonl.');
  }
  return records.map((record, i) => ({
    row: i + 1,
    fields: pick(record !== null && typeof record === 'object' && !Array.isArray(record) ? (record as Record<string, unknown>) : {}),
  }));
}
