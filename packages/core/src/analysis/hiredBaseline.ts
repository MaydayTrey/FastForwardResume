import { HiredBaselineSchema } from '@ffr/records';
import type { HiredBaseline, HiredStats, Target } from '@ffr/records';
import { CoreError } from '../errors.ts';
import { fetchProfiles, PROBE_LIMIT } from '../listings/hiredProbe.ts';
import type { ListingRepository } from '../listings/ports.ts';
import { listingsInSearch, searchKey } from '../listings/searches.ts';
import type { HttpJson } from '../listings/sources.ts';
import type { Clock, OwnerId, SettingsRepository } from '../ports.ts';
import type { TargetRepository } from '../roles/ports.ts';
import { titlesToSearch } from '../roles/target.ts';

/**
 * RR-51: what people who hold the target job had on the day they started it.
 *
 * Public profiles are bought through Bright Data's dataset filter, at most
 * ${PROBE_LIMIT} in one capped request, for people at the companies in the user's
 * own listings. Each profile is cut off at the start of the job: anything
 * later is ignored. The profiles are reduced to counts in memory and dropped;
 * only the counts are kept. Fewer than MIN_PEOPLE usable profiles are not
 * reported at all, so that no figure points at a person.
 */
export const MIN_PEOPLE = 10;
/** The dataset is refreshed monthly, so an answer is reused for this long. */
export const REUSE_DAYS = 30;
const MAX_COMPANIES = 40;
const MAX_TITLES = 4;
const KEY = 'hiredBaseline';

export interface HiredDeps {
  listings: ListingRepository;
  targets: TargetRepository;
  settings: SettingsRepository;
  http: HttpJson;
  clock: Clock;
  hasBrightDataKey(ownerId: OwnerId): Promise<boolean>;
}

const isObject = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v);
const str = (v: unknown) => (typeof v === 'string' ? v.trim() : typeof v === 'number' ? String(v) : '');
const list = (v: unknown) => (Array.isArray(v) ? v.filter(isObject) : []);
const norm = (s: string) => s.toLowerCase().replace(/[^a-z0-9+#]+/g, ' ').trim();
const titleCase = (s: string) => s.replace(/\b[a-z]/g, (c) => c.toUpperCase());
const MONTHS = ['jan', 'feb', 'mar', 'apr', 'may', 'jun', 'jul', 'aug', 'sep', 'oct', 'nov', 'dec'];

/** "Jun 2024" or "2024" as a count of months; null for "Present" or nothing. */
export function monthOf(value: unknown): number | null {
  const text = str(value).toLowerCase();
  const year = /\b(19|20)\d{2}\b/.exec(text);
  if (!year) return null;
  const month = MONTHS.findIndex((m) => text.includes(m));
  return Number(year[0]) * 12 + Math.max(0, month);
}

export function median(values: number[]): number {
  const sorted = [...values].sort((a, b) => a - b);
  if (sorted.length === 0) return 0;
  const mid = Math.floor(sorted.length / 2);
  return sorted.length % 2 === 1 ? sorted[mid]! : (sorted[mid - 1]! + sorted[mid]!) / 2;
}

interface Role {
  title: string;
  start: number | null;
}

/** A profile's jobs, newest first as the profile lists them. A company with several roles is opened out. */
function rolesOf(record: Record<string, unknown>): Role[] {
  return list(record.experience).flatMap((entry) => {
    const inner = list(entry.positions);
    const own = inner.length > 0 ? inner : [entry];
    return own.map((p) => ({ title: str(p.title), start: monthOf(p.start_date) })).filter((r) => r.title !== '');
  });
}

/** One person, reduced to what they had before the job. Null when the job is not on the profile. */
export interface PersonFacts {
  dated: boolean;
  priorTitles: string[];
  internship: boolean;
  monthsBefore: number | null;
  education: boolean;
  studying: boolean | null;
  yearsAfterStudy: number | null;
  listed: HiredStats['listedNow'];
}

export function factsOf(record: unknown, titles: string[]): PersonFacts | null {
  if (!isObject(record)) return null;
  const wanted = titles.map(norm).filter((t) => t !== '');
  const roles = rolesOf(record);
  // The newest role that carries one of the titles is the job in question.
  const at = roles.findIndex((r) => wanted.some((t) => norm(r.title).includes(t)));
  if (at < 0) return null;
  const started = roles[at]!.start;
  // Earlier jobs: those that began before it when dates are given, otherwise those the profile lists after it.
  const prior = roles.slice(at + 1).filter((r) => started === null || r.start === null || r.start <= started);
  const starts = prior.map((r) => r.start).filter((m): m is number => m !== null);
  const ends = list(record.education).map((e) => monthOf(e.end_year)).filter((m): m is number => m !== null);
  const lastStudy = ends.length > 0 ? Math.max(...ends) : null;
  const has = (name: string) => (list(record[name]).length > 0 ? 1 : 0);
  return {
    dated: started !== null,
    priorTitles: [...new Set(prior.map((r) => norm(r.title)).filter((t) => t.length >= 3 && t.length <= 80))],
    internship: prior.some((r) => /\bintern(ship)?\b|\bco-?op\b/i.test(r.title)),
    monthsBefore: started !== null && starts.length > 0 ? Math.max(0, started - Math.min(...starts)) : null,
    education: list(record.education).length > 0,
    studying: started !== null && lastStudy !== null ? Math.floor(lastStudy / 12) > Math.floor(started / 12) : null,
    yearsAfterStudy: started !== null && lastStudy !== null && Math.floor(lastStudy / 12) <= Math.floor(started / 12) ? Math.floor(started / 12) - Math.floor(lastStudy / 12) : null,
    listed: { certifications: has('certifications'), projects: has('projects'), volunteering: has('volunteer_experience'), awards: has('honors_and_awards'), courses: has('courses'), languages: has('languages') },
  };
}

/** Counts across the group. A figure that rests on dates is left out when fewer than three people gave them. */
export function tally(people: PersonFacts[]): HiredStats {
  const shared = new Map<string, number>();
  for (const p of people) for (const t of p.priorTitles) shared.set(t, (shared.get(t) ?? 0) + 1);
  const some = (values: (number | null)[]) => values.filter((v): v is number => v !== null);
  const months = some(people.map((p) => p.monthsBefore));
  const years = some(people.map((p) => p.yearsAfterStudy));
  const sum = (key: keyof HiredStats['listedNow']) => people.reduce((n, p) => n + p.listed[key], 0);
  return {
    people: people.length,
    dated: people.filter((p) => p.dated).length,
    priorRolesMedian: median(people.map((p) => p.priorTitles.length)),
    noPriorRole: people.filter((p) => p.priorTitles.length === 0).length,
    priorInternship: people.filter((p) => p.internship).length,
    // A title only one or two people held could point at them, so it is not kept.
    priorTitles: [...shared].filter(([, n]) => n >= 3).sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0])).slice(0, 8).map(([title, n]) => ({ title: titleCase(title).slice(0, 80), people: n })),
    monthsBeforeMedian: months.length >= 3 ? median(months) : null,
    educationListed: people.filter((p) => p.education).length,
    studyingAtStart: people.filter((p) => p.studying === true).length,
    yearsAfterStudyMedian: years.length >= 3 ? median(years) : null,
    listedNow: { certifications: sum('certifications'), projects: sum('projects'), volunteering: sum('volunteering'), awards: sum('awards'), courses: sum('courses'), languages: sum('languages') },
  };
}

/** The counts as plain sentences, for the page and for the model. */
export function baselineLines(stats: HiredStats): string[] {
  const of = (n: number) => `${n} of ${stats.people}`;
  const span = (months: number) => (months >= 24 ? `about ${Math.round(months / 12)} years` : `about ${Math.round(months)} months`);
  return [
    `Typically ${Number.isInteger(stats.priorRolesMedian) ? stats.priorRolesMedian : `${Math.floor(stats.priorRolesMedian)} to ${Math.ceil(stats.priorRolesMedian)}`} earlier ${stats.priorRolesMedian === 1 ? 'job' : 'jobs'} listed before this one; ${of(stats.noPriorRole)} listed none.`,
    `${of(stats.priorInternship)} had held an internship or co-op first.`,
    ...(stats.priorTitles.length > 0 ? [`Earlier job titles they share: ${stats.priorTitles.map((t) => `${t.title} (${t.people})`).join(', ')}.`] : []),
    ...(stats.monthsBeforeMedian !== null ? [`From their first listed job to starting this one: typically ${span(stats.monthsBeforeMedian)}.`] : []),
    `${of(stats.educationListed)} list their education.${stats.yearsAfterStudyMedian !== null ? ` They started typically ${stats.yearsAfterStudyMedian === 0 ? 'in the year they finished studying' : stats.yearsAfterStudyMedian < 1 ? 'within a year of finishing their studies' : `about ${Math.round(stats.yearsAfterStudyMedian)} ${Math.round(stats.yearsAfterStudyMedian) === 1 ? 'year' : 'years'} after finishing their studies`}.` : ''}${stats.studyingAtStart > 0 ? ` ${stats.studyingAtStart} were still studying.` : ''}`,
    `Listed on their profiles today, so possibly gained after they started: certifications ${of(stats.listedNow.certifications)}, projects ${of(stats.listedNow.projects)}, volunteering ${of(stats.listedNow.volunteering)}, awards ${of(stats.listedNow.awards)}.`,
  ];
}

/** The one request: people in the US, now at one of the user's listed companies, with the job among their roles. */
/**
 * Bright Data cannot filter on a field inside the work history (it answered
 * "unsupported filters: experience.title" on 25 December 2026), so the title
 * is looked for in a whole field: the work history, or the summary.
 */
export const TITLE_FIELDS = ['experience', 'about'] as const;

export function baselineFilter(target: Pick<Target, 'title' | 'chosenTitles'>, companies: string[], field: (typeof TITLE_FIELDS)[number] = 'experience') {
  const titles = titlesToSearch(target as Target).slice(0, MAX_TITLES).map((t) => titleCase(t.trim()));
  return {
    operator: 'and' as const,
    filters: [
      { name: 'country_code', operator: '=', value: 'US' },
      { name: 'current_company_name', operator: 'in', value: companies.slice(0, MAX_COMPANIES) },
      // A list means: contains at least one of these.
      { name: field, operator: 'includes', value: titles.length === 1 ? titles[0]! : titles },
    ],
  };
}

async function saved(deps: Pick<HiredDeps, 'settings'>, ownerId: OwnerId): Promise<HiredBaseline | null> {
  const parsed = HiredBaselineSchema.safeParse(await deps.settings.get(ownerId, KEY));
  return parsed.success ? parsed.data : null;
}

/** The baseline for the current target role, or null when none has been gathered for it. */
export async function currentHiredBaseline(deps: Pick<HiredDeps, 'settings' | 'targets'>, ownerId: OwnerId): Promise<HiredBaseline | null> {
  const [baseline, target] = await Promise.all([saved(deps, ownerId), deps.targets.get(ownerId)]);
  return baseline && target && searchKey(baseline.title) === searchKey(target.title) ? baseline : null;
}

export interface HiredBaselineState {
  baseline: HiredBaseline | null;
  lines: string[];
  /** Why a run cannot start now; empty when it can. */
  blocked: string;
  companies: number;
  limit: number;
  minPeople: number;
}

async function stateOf(deps: HiredDeps, ownerId: OwnerId): Promise<HiredBaselineState & { names: string[]; target: Target | undefined }> {
  const [baseline, target, listings, key] = await Promise.all([currentHiredBaseline(deps, ownerId), deps.targets.get(ownerId), listingsInSearch(deps, ownerId), deps.hasBrightDataKey(ownerId)]);
  const counts = new Map<string, number>();
  for (const l of listings) if (l.company.trim() !== '') counts.set(l.company.trim(), (counts.get(l.company.trim()) ?? 0) + 1);
  const names = [...counts].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0])).map(([name]) => name).slice(0, MAX_COMPANIES);
  const fresh = baseline !== null && deps.clock().getTime() - new Date(baseline.ranAt).getTime() < REUSE_DAYS * 86_400_000;
  const blocked = !key
    ? 'Save a Bright Data key on the Setup page first.'
    : !target
      ? 'Set your target role first.'
      : names.length === 0
        ? 'Collect some listings first: the search looks only at the companies in your listings.'
        : fresh
          ? `Gathered on ${baseline!.ranAt.slice(0, 10)}. The data behind it changes monthly, so it is not bought again within ${REUSE_DAYS} days.`
          : '';
  return { baseline, lines: baseline?.stats ? baselineLines(baseline.stats) : [], blocked, companies: names.length, limit: PROBE_LIMIT, minPeople: MIN_PEOPLE, names, target };
}

export async function getHiredBaseline(deps: HiredDeps, ownerId: OwnerId): Promise<HiredBaselineState> {
  const { names: _names, target: _target, ...state } = await stateOf(deps, ownerId);
  return state;
}

/** Buys at most ${PROBE_LIMIT} profiles, reduces them to counts and keeps only the counts. */
export async function runHiredBaseline(deps: HiredDeps, ownerId: OwnerId): Promise<HiredBaselineState> {
  const state = await stateOf(deps, ownerId);
  if (state.blocked !== '' || !state.target) throw new CoreError('invalid_settings', state.blocked || 'Set your target role first.');
  const titles = titlesToSearch(state.target).slice(0, MAX_TITLES);
  // One way of asking, then the other only if the first bought nothing: a refused search and one that matches nobody are both free.
  let rows: unknown[] = [];
  let via: (typeof TITLE_FIELDS)[number] = 'experience';
  let refused: unknown;
  for (const field of TITLE_FIELDS) {
    try {
      rows = (await fetchProfiles(deps.http, baselineFilter(state.target, state.names, field))).rows;
    } catch (err) {
      refused = err;
      continue;
    }
    refused = undefined;
    via = field;
    if (rows.length > 0) break;
  }
  if (refused) throw refused;
  // From here on only counts exist: each record is reduced and let go.
  const people = rows.map((row) => factsOf(row, titles)).filter((p): p is PersonFacts => p !== null);
  const baseline: HiredBaseline = { title: state.target.title, ranAt: deps.clock().toISOString(), returned: rows.length, via, stats: people.length >= MIN_PEOPLE ? tally(people) : null };
  await deps.settings.set(ownerId, KEY, baseline, deps.clock());
  return getHiredBaseline(deps, ownerId);
}
