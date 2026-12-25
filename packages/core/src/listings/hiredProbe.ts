import { CoreError } from '../errors.ts';
import type { HttpJson } from './sources.ts';

/**
 * RR-50 spike: one small, capped question to Bright Data's dataset filter, to
 * learn whether profiles of people in a role come back with dated work
 * history. Every record returned is charged to the user, so the cap is fixed
 * here and checked again where the request is sent. Nothing about a person is
 * kept: the answer is reduced to counts in memory and the records are dropped.
 */
export const PROBE_LIMIT = 25;
export const PROFILES_DATASET = 'gd_l1viktl72bvl7bjuj0';
const API = 'https://api.brightdata.com/datasets';
const MAX_POLLS = 60;

export interface ProbeCondition {
  name: string;
  operator: '=' | 'includes';
  value: string;
}

export interface ProbeField {
  name: string;
  type: string;
}

export interface ProbeResult {
  /** What Bright Data says the snapshot holds and cost, before anything is downloaded. */
  snapshotSize: number;
  cost: number | null;
  downloaded: number;
  /** For each field, how many of the records had something in it. */
  filled: Record<string, number>;
  /** For each list of entries (experience, education and so on): the keys seen, and the shapes of any dates. */
  lists: Record<string, { records: number; keys: Record<string, number>; shapes: Record<string, string[]> }>;
}

const isObject = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v);
const present = (v: unknown) => v !== null && v !== undefined && v !== '' && !(Array.isArray(v) && v.length === 0) && !(isObject(v) && Object.keys(v).length === 0);
/** The form of a value with every letter and digit replaced, so a date's format can be seen without the date. */
export const shapeOf = (v: unknown) => String(v).slice(0, 24).replace(/[A-Za-z]/g, 'a').replace(/[0-9]/g, '9');

export async function probeFields(http: HttpJson): Promise<ProbeField[]> {
  const meta = await http.getJson(`${API}/${PROFILES_DATASET}/metadata`);
  const fields = isObject(meta) && isObject(meta.fields) ? meta.fields : {};
  return Object.entries(fields)
    .filter(([, f]) => !isObject(f) || f.active !== false)
    .map(([name, f]) => ({ name, type: isObject(f) && typeof f.type === 'string' ? f.type : 'unknown' }));
}

/** The request body. Kept apart so a test can show that the cap and a real filter are always present. */
export function probeRequest(conditions: ProbeCondition[]) {
  const filters = conditions.map((c) => ({ name: c.name.trim(), operator: c.operator, value: c.value.trim() }));
  if (filters.length < 2 || filters.length > 4 || filters.some((f) => f.name === '' || f.value.length < 2)) {
    throw new CoreError('invalid_settings', 'A probe needs two to four conditions, each with a field and a value, so that it cannot match the whole dataset.');
  }
  return { dataset_id: PROFILES_DATASET, records_limit: PROBE_LIMIT, filter: { operator: 'and', filters } };
}

export function summarise(records: unknown[]): Pick<ProbeResult, 'downloaded' | 'filled' | 'lists'> {
  const filled: Record<string, number> = {};
  const lists: ProbeResult['lists'] = {};
  for (const record of records) {
    if (!isObject(record)) continue;
    for (const [name, value] of Object.entries(record)) {
      if (!present(value)) continue;
      filled[name] = (filled[name] ?? 0) + 1;
      if (!Array.isArray(value) || !value.some(isObject)) continue;
      const list = (lists[name] ??= { records: 0, keys: {}, shapes: {} });
      list.records += 1;
      for (const entry of value.filter(isObject)) {
        for (const [key, inner] of Object.entries(entry)) {
          if (!present(inner)) continue;
          list.keys[key] = (list.keys[key] ?? 0) + 1;
          // Only the form of a date is kept, never the date.
          if (/date|year|duration|start|end/i.test(key) && !isObject(inner) && !Array.isArray(inner)) {
            const shapes = (list.shapes[key] ??= []);
            const shape = shapeOf(inner);
            if (!shapes.includes(shape) && shapes.length < 5) shapes.push(shape);
          }
        }
      }
    }
  }
  return { downloaded: records.length, filled, lists };
}

/** What a capped request found: how many records Bright Data says it holds, and the records themselves, in memory only. */
export interface ProfileFetch {
  snapshotSize: number;
  cost: number | null;
  rows: unknown[];
}

/**
 * Sends one filter, capped, waits for it and downloads it without writing anything to disk.
 * `filter` must hold at least two conditions; the fetcher refuses the request otherwise.
 */
export async function fetchProfiles(http: HttpJson, filter: { operator: 'and'; filters: unknown[] }): Promise<ProfileFetch> {
  if (filter.filters.length < 2) throw new CoreError('invalid_settings', 'A profile search needs at least two conditions, so that it cannot match the whole dataset.');
  const body = { dataset_id: PROFILES_DATASET, records_limit: PROBE_LIMIT, filter };
  // The limit is sent in the address and in the body: the documentation shows both places.
  // A refusal is shown to the user in the source's own words; nothing is bought when a request is refused.
  const started = await http.getJson(`${API}/filter?dataset_id=${PROFILES_DATASET}&records_limit=${PROBE_LIMIT}`, body, 'never').catch((err: unknown) => {
    throw new CoreError('source_unavailable', `Bright Data did not accept the search, so nothing was bought. ${err instanceof Error ? err.message : ''}`.trim());
  });
  const id = isObject(started) && typeof started.snapshot_id === 'string' ? started.snapshot_id : '';
  if (!/^[A-Za-z0-9_-]{4,80}$/.test(id)) throw new CoreError('source_unavailable', 'Bright Data did not say where the answer will be.');

  let size = 0;
  let cost: number | null = null;
  for (let poll = 0; ; poll += 1) {
    const meta = await http.getJson(`${API}/snapshots/${id}`, undefined, 'never');
    const status = isObject(meta) ? meta.status : undefined;
    if (status === 'failed') {
      const why = isObject(meta) ? [meta.error_code, meta.error, meta.warning].filter((x) => typeof x === 'string').join(': ').slice(0, 300) : '';
      // A search that matched nobody is an answer, not a failure, and is not charged.
      if (/did not match any records/i.test(why)) return { snapshotSize: 0, cost: 0, rows: [] };
      throw new CoreError('source_unavailable', `Bright Data could not build the answer${why ? ` (${why})` : ''}.`);
    }
    if (status === 'ready' && isObject(meta)) {
      size = typeof meta.dataset_size === 'number' ? meta.dataset_size : 0;
      cost = typeof meta.cost === 'number' ? meta.cost : null;
      break;
    }
    if (poll >= MAX_POLLS) throw new CoreError('source_unavailable', 'Bright Data had not finished after several minutes. Nothing was downloaded.');
  }
  // A snapshot larger than the cap is not what was asked for: report it and download nothing.
  if (size === 0 || size > PROBE_LIMIT) return { snapshotSize: size, cost, rows: [] };
  const rows = await http.getJson(`${API}/snapshots/${id}/download?format=json`, undefined, 'never');
  return { snapshotSize: size, cost, rows: Array.isArray(rows) ? rows.slice(0, PROBE_LIMIT) : [] };
}

export async function runProbe(http: HttpJson, conditions: ProbeCondition[]): Promise<ProbeResult> {
  const body = probeRequest(conditions);
  const known = new Set((await probeFields(http)).map((f) => f.name.split('.')[0]));
  const unknown = body.filter.filters.find((f) => !known.has(f.name.split('.')[0]!));
  if (unknown) throw new CoreError('invalid_settings', `The dataset has no field called ${unknown.name}.`);
  const { snapshotSize, cost, rows } = await fetchProfiles(http, { operator: 'and', filters: body.filter.filters });
  return { snapshotSize, cost, ...summarise(rows) };
}
