import { ApplicationInputSchema, LaterStageSchema } from '@ffr/records';
import type { Application, ApplicationInput } from '@ffr/records';
import { CoreError } from '../errors.ts';
import type { OwnerId } from '../ports.ts';
import { addStage, listApplications, logApplication } from './applications.ts';
import type { TrackerDeps } from './applications.ts';
import { companyKey } from './naming.ts';

/**
 * RR-32: the tracker as a CSV file, out and in. One row is one application;
 * the stages it reached are in one cell, as "interview 2026-01-10; offer
 * 2026-01-20". Made and read on this computer; nothing is sent anywhere.
 */
export const CSV_COLUMNS = ['company', 'position', 'level', 'employment_type', 'arrangement', 'source', 'applied_on', 'link', 'resume_version', 'notes', 'stages'] as const;
export const MAX_IMPORT_ROWS = 500;

/** A cell a spreadsheet would run as a formula is made plain text. */
const safe = (value: string) => (/^[=+\-@\t\r]/.test(value) ? `'${value}` : value);
const cell = (value: string) => {
  const text = safe(value);
  return /[",\r\n]/.test(text) ? `"${text.replace(/"/g, '""')}"` : text;
};

export function applicationsCsv(applications: Application[]): string {
  const rows = applications.map((a) => [
    a.company.name,
    a.position.title,
    a.position.level,
    a.position.employmentType,
    a.position.arrangement,
    a.source,
    a.appliedOn,
    a.link,
    a.resume.versionName,
    a.notes,
    // "applied" is the row itself, and a ghosting the app worked out is not a recorded stage.
    a.stages.filter((s) => s.stage !== 'applied' && !s.automatic).map((s) => `${s.stage} ${s.occurredOn}`).join('; '),
  ]);
  return [CSV_COLUMNS as readonly string[], ...rows].map((row) => row.map(cell).join(',')).join('\r\n') + '\r\n';
}

/** Reads CSV text into rows of cells: quoted cells, doubled quotes, and line breaks inside quotes. */
export function parseCsv(text: string): string[][] {
  const rows: string[][] = [];
  let row: string[] = [];
  let value = '';
  let quoted = false;
  const body = text.replace(/^\uFEFF/, '');
  for (let i = 0; i < body.length; i += 1) {
    const c = body[i]!;
    if (quoted) {
      if (c === '"' && body[i + 1] === '"') {
        value += '"';
        i += 1;
      } else if (c === '"') quoted = false;
      else value += c;
    } else if (c === '"' && value === '') quoted = true;
    else if (c === ',') {
      row.push(value);
      value = '';
    } else if (c === '\n' || c === '\r') {
      if (c === '\r' && body[i + 1] === '\n') i += 1;
      row.push(value);
      value = '';
      rows.push(row);
      row = [];
    } else value += c;
  }
  if (value !== '' || row.length > 0) rows.push([...row, value]);
  return rows.filter((r) => r.some((v) => v.trim() !== ''));
}

export interface ImportResult {
  added: number;
  /** Rows that match an application already held: same company, position and date. */
  skipped: number;
  errors: { row: number; message: string }[];
}

const unsafe = (value: string) => (/^'[=+\-@]/.test(value) ? value.slice(1) : value);
const sameAs = (a: { company: string; position: string; appliedOn: string }) => `${companyKey(a.company)}|${a.position.trim().toLowerCase()}|${a.appliedOn}`;

/**
 * Adds the rows of a CSV file as applications. Each needs a resume version,
 * because an application records the resume that was sent: a row naming one
 * of the user's versions uses it, and any other row uses `resumeVersionId`.
 */
export async function importApplications(deps: TrackerDeps, ownerId: OwnerId, csv: string, resumeVersionId: string): Promise<ImportResult> {
  const rows = parseCsv(csv);
  if (rows.length < 2) throw new CoreError('invalid_settings', 'The file has no rows under its heading line.');
  const heading = rows[0]!.map((h) => h.trim().toLowerCase().replace(/[\s-]+/g, '_'));
  for (const need of ['company', 'position', 'applied_on']) {
    if (!heading.includes(need)) throw new CoreError('invalid_settings', `The file needs a column called ${need}. The columns this app writes are: ${CSV_COLUMNS.join(', ')}.`);
  }
  if (rows.length - 1 > MAX_IMPORT_ROWS) throw new CoreError('invalid_settings', `The file has ${rows.length - 1} rows; at most ${MAX_IMPORT_ROWS} are read at once.`);
  const versions = await deps.versions.list(ownerId);
  if (!versions.some((v) => v.id === resumeVersionId)) throw new CoreError('not_found', 'Choose one of your resume versions for the rows that do not name one.');
  const held = new Set((await listApplications(deps, ownerId)).map((a) => sameAs({ company: a.company.name, position: a.position.title, appliedOn: a.appliedOn })));

  const result: ImportResult = { added: 0, skipped: 0, errors: [] };
  const fail = (row: number, message: string) => void (result.errors.length < 50 && result.errors.push({ row, message: message.slice(0, 200) }));
  for (let i = 1; i < rows.length; i += 1) {
    const get = (name: string) => unsafe((rows[i]![heading.indexOf(name)] ?? '').trim());
    const named = versions.find((v) => v.name.toLowerCase() === get('resume_version').toLowerCase());
    const input = ApplicationInputSchema.safeParse({
      companyName: get('company'),
      positionTitle: get('position'),
      titleFamily: '',
      level: get('level') || 'entry',
      employmentType: get('employment_type') || 'full_time',
      arrangement: get('arrangement') || 'on_site',
      link: get('link'),
      source: get('source') || 'other',
      appliedOn: get('applied_on'),
      resumeVersionId: named?.id ?? resumeVersionId,
      notes: get('notes'),
    } satisfies Record<keyof ApplicationInput, unknown>);
    if (!input.success) {
      const issue = input.error.issues[0];
      fail(i + 1, `${issue?.path.join('.') || 'row'}: ${issue?.message ?? 'not readable'}`);
      continue;
    }
    const key = sameAs({ company: input.data.companyName, position: input.data.positionTitle, appliedOn: input.data.appliedOn });
    if (held.has(key)) {
      result.skipped += 1;
      continue;
    }
    try {
      const application = await logApplication(deps, ownerId, input.data);
      held.add(key);
      result.added += 1;
      for (const part of get('stages').split(';').map((p) => p.trim()).filter(Boolean)) {
        const [stage, occurredOn] = part.split(/\s+/);
        const known = LaterStageSchema.safeParse(stage?.toLowerCase());
        if (!known.success || !occurredOn) {
          fail(i + 1, `The application was added, but the stage "${part}" was not understood.`);
          continue;
        }
        try {
          await addStage(deps, ownerId, { applicationId: application.id, stage: known.data, occurredOn, note: '' });
        } catch (err) {
          fail(i + 1, `The application was added, but the stage "${part}" was not: ${err instanceof Error ? err.message : 'refused'}`);
        }
      }
    } catch (err) {
      fail(i + 1, err instanceof Error ? err.message : 'This row could not be added.');
    }
  }
  return result;
}
