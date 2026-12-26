import { CompanyBaselineSchema, HiredBaselineSchema } from '@ffr/records';
import type { CompanyBaseline, HiredBaseline, HiredStats, Target } from '@ffr/records';
import { companyKey } from '../tracker/naming.ts';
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
/** Raised when the counting changes, so that an answer made the old way can be gathered once more. */
export const BASELINE_METHOD = 2;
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
  end: number | null;
}

/** Kinds of job, by rule from the title. The first that fits is used. */
const KINDS: [string, RegExp][] = [
  ['military service', /\b(army|navy|marines?|air force|military|sergeant|infantry)\b/],
  ['sales', /\b(sales|account (executive|manager)|business development|sdr|bdr|realtor|real estate agent)\b/],
  ['recruiting', /\b(recruit\w*|talent|staffing|sourcer)\b/],
  ['marketing or communications', /\b(marketing|social media|brand|content|communications|public relations)\b/],
  ['teaching or coaching', /\b(teach\w*|tutor|coach|instructor|counselor|professor)\b/],
  ['technical or analytical', /\b(engineer\w*|developer|analyst|data|software|scientist|technician)\b/],
  ['customer service, retail or hospitality', /\b(customer|support|server|barista|bartender|cashier|retail|store|host|hostess|waiter|waitress|crew|front desk|teller|associate)\b/],
  ['managing people or a business', /\b(manager|director|founder|owner|president|supervisor|head|chief)\b/],
  ['office or operations', /\b(admin\w*|assistant|coordinator|operations|office|clerk|receptionist|specialist)\b/],
];
export function kindOf(title: string): string {
  const t = norm(title);
  return KINDS.find(([, test]) => test.test(t))?.[0] ?? 'other work';
}

const LEVELS: [string, RegExp][] = [
  ['a doctorate', /\b(ph ?d|doctor\w*|j ?d|m ?d)\b/],
  ['a master’s degree', /\b(master\w*|mba|m ?sc?|m ?a|m ?ed)\b/],
  ['a bachelor’s degree', /\b(bachelor\w*|b ?sc?|b ?a|bba|b ?eng?)\b/],
  ['an associate degree', /\b(associate\w*|a ?a ?s?)\b/],
];
const levelOf = (degree: string) => LEVELS.find(([, test]) => test.test(norm(degree)))?.[0] ?? '';

/** A profile's jobs, newest first as the profile lists them. A company with several roles is opened out. */
function rolesOf(record: Record<string, unknown>): Role[] {
  return list(record.experience).flatMap((entry) => {
    const inner = list(entry.positions);
    const own = inner.length > 0 ? inner : [entry];
    return own.map((p) => ({ title: str(p.title), start: monthOf(p.start_date), end: monthOf(p.end_date) })).filter((r) => r.title !== '');
  });
}

/** One person, reduced to what they had before the job. Null when the job is not on the profile. */
export interface PersonFacts {
  dated: boolean;
  priorTitles: string[];
  kinds: string[];
  tenureMonths: number | null;
  degree: string;
  studyFields: string[];
  certificates: string[];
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
  const matches = roles.map((r, i) => ({ r, i })).filter(({ r }) => wanted.some((t) => norm(r.title).includes(t)));
  if (matches.length === 0) return null;
  // The job in question is the FIRST time they held it: the earliest by date, or failing dates the one listed last.
  const datedMatches = matches.filter(({ r }) => r.start !== null);
  const { r: job, i: at } = datedMatches.length > 0 ? datedMatches.reduce((first, m) => (m.r.start! < first.r.start! ? m : first)) : matches[matches.length - 1]!;
  const started = job.start;
  // Everything before it: by date where both have one, otherwise by the order the profile lists jobs in (newest first).
  const prior = roles.filter((r, i) => i !== at && (started !== null && r.start !== null ? r.start < started || (r.start === started && i > at) : i > at));
  const starts = prior.map((r) => r.start).filter((m): m is number => m !== null);
  const stays = prior.map((r) => (r.start !== null && r.end !== null && r.end >= r.start ? r.end - r.start : null)).filter((m): m is number => m !== null);
  const schools = list(record.education);
  const ends = schools.map((e) => monthOf(e.end_year)).filter((m): m is number => m !== null);
  const lastStudy = ends.length > 0 ? Math.max(...ends) : null;
  // Studies finished by the year they started, or undated.
  const finished = schools.filter((e) => { const end = monthOf(e.end_year); return started === null || end === null || Math.floor(end / 12) <= Math.floor(started / 12); });
  const degrees = finished.map((e) => levelOf(`${str(e.degree)} ${str(e.field)} ${str(e.description)}`)).filter((l) => l !== '');
  const has = (name: string) => (list(record[name]).length > 0 ? 1 : 0);
  return {
    dated: started !== null,
    priorTitles: [...new Set(prior.map((r) => norm(r.title)).filter((t) => t.length >= 3 && t.length <= 80))],
    kinds: [...new Set(prior.map((r) => kindOf(r.title)))],
    tenureMonths: stays.length > 0 ? median(stays) : null,
    degree: LEVELS.map(([level]) => level).find((level) => degrees.includes(level)) ?? '',
    studyFields: [...new Set(finished.map((e) => norm(str(e.field) || str(e.field_of_study))).filter((t) => t.length >= 3 && t.length <= 80))],
    certificates: [...new Set(list(record.certifications).map((c) => norm(str(c.title))).filter((t) => t.length >= 3 && t.length <= 100))],
    internship: prior.some((r) => /\bintern(ship)?\b|\bco-?op\b/i.test(r.title)),
    monthsBefore: started !== null && starts.length > 0 ? Math.max(0, started - Math.min(...starts)) : null,
    education: schools.length > 0,
    studying: started !== null && lastStudy !== null ? Math.floor(lastStudy / 12) > Math.floor(started / 12) : null,
    yearsAfterStudy: started !== null && lastStudy !== null && Math.floor(lastStudy / 12) <= Math.floor(started / 12) ? Math.floor(started / 12) - Math.floor(lastStudy / 12) : null,
    listed: { certifications: has('certifications'), projects: has('projects'), volunteering: has('volunteer_experience'), awards: has('honors_and_awards'), courses: has('courses'), languages: has('languages') },
  };
}

/** Counts across the group. A figure that rests on dates is left out when fewer than three people gave them. */
export function tally(people: PersonFacts[]): HiredStats {
  // How many people share each value; a value only one or two people have could point at them, so it is not kept.
  const sharedBy = (pick: (p: PersonFacts) => string[], most: number, least = 3) => {
    const counts = new Map<string, number>();
    for (const p of people) for (const v of new Set(pick(p))) counts.set(v, (counts.get(v) ?? 0) + 1);
    return [...counts].filter(([, n]) => n >= least).sort((x, y) => y[1] - x[1] || x[0].localeCompare(y[0])).slice(0, most);
  };
  const stays = people.map((p) => p.tenureMonths).filter((v): v is number => v !== null);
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
    priorTitles: sharedBy((p) => p.priorTitles, 8).map(([title, n]) => ({ title: titleCase(title).slice(0, 80), people: n })),
    priorKinds: sharedBy((p) => p.kinds, 10).map(([kind, n]) => ({ kind, people: n })),
    tenureMonthsMedian: stays.length >= 3 ? median(stays) : null,
    degrees: sharedBy((p) => (p.degree ? [p.degree] : []), 6).map(([level, n]) => ({ level, people: n })),
    studyFields: sharedBy((p) => p.studyFields, 6).map(([field, n]) => ({ field: titleCase(field).slice(0, 80), people: n })),
    certificates: sharedBy((p) => p.certificates, 6).map(([name, n]) => ({ name: titleCase(name).slice(0, 100), people: n })),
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
    ...(stats.priorKinds.length > 0 ? [`Kinds of earlier jobs: ${stats.priorKinds.map((k) => `${k.kind} (${of(k.people)})`).join(', ')}.`] : []),
    ...(stats.tenureMonthsMedian !== null ? [`They typically stayed ${span(stats.tenureMonthsMedian)} in an earlier job.`] : []),
    ...(stats.monthsBeforeMedian !== null ? [`From their first listed job to starting this one: typically ${span(stats.monthsBeforeMedian)}.`] : []),
    `${of(stats.educationListed)} list their education.${stats.yearsAfterStudyMedian !== null ? ` They started typically ${stats.yearsAfterStudyMedian === 0 ? 'in the year they finished studying' : stats.yearsAfterStudyMedian < 1 ? 'within a year of finishing their studies' : `about ${Math.round(stats.yearsAfterStudyMedian)} ${Math.round(stats.yearsAfterStudyMedian) === 1 ? 'year' : 'years'} after finishing their studies`}.` : ''}${stats.studyingAtStart > 0 ? ` ${stats.studyingAtStart} were still studying.` : ''}`,
    ...(stats.degrees.length > 0 || stats.studyFields.length > 0 ? [`${stats.degrees.length > 0 ? `Highest degree stated by then: ${stats.degrees.map((d) => `${d.level} (${of(d.people)})`).join(', ')}. ` : ''}${stats.studyFields.length > 0 ? `Fields of study they share: ${stats.studyFields.map((x) => `${x.field} (${x.people})`).join(', ')}.` : ''}`.trim()] : []),
    ...(stats.certificates.length > 0 ? [`Certificates several list today (undated): ${stats.certificates.map((c) => `${c.name} (${c.people})`).join(', ')}.`] : []),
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
  /** The target role the counts are for. */
  role: string;
  /** Why a run cannot start now; empty when it can. */
  blocked: string;
  /** The counts were made an older way and may be gathered once more. */
  outdated: boolean;
  companies: number;
  limit: number;
  minPeople: number;
}

async function stateOf(deps: HiredDeps, ownerId: OwnerId): Promise<HiredBaselineState & { names: string[]; target: Target | undefined }> {
  const [baseline, target, listings, key] = await Promise.all([currentHiredBaseline(deps, ownerId), deps.targets.get(ownerId), listingsInSearch(deps, ownerId), deps.hasBrightDataKey(ownerId)]);
  const counts = new Map<string, number>();
  for (const l of listings) if (l.company.trim() !== '') counts.set(l.company.trim(), (counts.get(l.company.trim()) ?? 0) + 1);
  const names = [...counts].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0])).map(([name]) => name).slice(0, MAX_COMPANIES);
  const fresh = baseline !== null && baseline.method === BASELINE_METHOD && deps.clock().getTime() - new Date(baseline.ranAt).getTime() < REUSE_DAYS * 86_400_000;
  const blocked = !key
    ? 'Save a Bright Data key on the Setup page first.'
    : !target
      ? 'Set your target role first.'
      : names.length === 0
        ? 'Collect some listings first: the search looks only at the companies in your listings.'
        : fresh
          ? `Gathered on ${baseline!.ranAt.slice(0, 10)}. The data behind it changes monthly, so it is not bought again within ${REUSE_DAYS} days.`
          : '';
  return { baseline, lines: baseline?.stats ? baselineLines(baseline.stats) : [], role: target?.title ?? '', blocked, outdated: baseline !== null && baseline.method !== BASELINE_METHOD, companies: names.length, limit: PROBE_LIMIT, minPeople: MIN_PEOPLE, names, target };
}

export async function getHiredBaseline(deps: HiredDeps, ownerId: OwnerId): Promise<HiredBaselineState> {
  const { names: _names, target: _target, ...state } = await stateOf(deps, ownerId);
  return state;
}

/** Buys at most ${PROBE_LIMIT} profiles, reduces them to counts and keeps only the counts. */
export async function runHiredBaseline(deps: HiredDeps, ownerId: OwnerId): Promise<HiredBaselineState> {
  const state = await stateOf(deps, ownerId);
  if (state.blocked !== '' || !state.target) throw new CoreError('invalid_settings', state.blocked || 'Set your target role first.');
  await deps.settings.set(ownerId, KEY, await buy(deps, state.target, state.names), deps.clock());
  return getHiredBaseline(deps, ownerId);
}

/** The one capped request, reduced to counts. Used for all the user's companies together, or for one of them. */
async function buy(deps: Pick<HiredDeps, 'http' | 'clock'>, target: Target, companies: string[]): Promise<HiredBaseline> {
  const titles = titlesToSearch(target).slice(0, MAX_TITLES);
  // One way of asking, then the other only if the first bought nothing: a refused search and one that matches nobody are both free.
  let rows: unknown[] = [];
  let via: (typeof TITLE_FIELDS)[number] = 'experience';
  let refused: unknown;
  for (const field of TITLE_FIELDS) {
    try {
      rows = (await fetchProfiles(deps.http, baselineFilter(target, companies, field))).rows;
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
  return { title: target.title, ranAt: deps.clock().toISOString(), returned: rows.length, via, method: BASELINE_METHOD, stats: people.length >= MIN_PEOPLE ? tally(people) : null };
}

// ---- One company (Sprint 11) -------------------------------------------------------

const COMPANY_KEY = 'hiredByCompany';
/** Company answers kept; the oldest go first. */
const MAX_KEPT = 80;
const keptKey = (company: string, title: string) => `${companyKey(company)}|${searchKey(title)}`;

async function keptCompanies(deps: Pick<HiredDeps, 'settings'>, ownerId: OwnerId): Promise<Record<string, CompanyBaseline>> {
  const raw = await deps.settings.get(ownerId, COMPANY_KEY);
  const out: Record<string, CompanyBaseline> = {};
  if (isObject(raw)) for (const [key, value] of Object.entries(raw)) { const parsed = CompanyBaselineSchema.safeParse(value); if (parsed.success) out[key] = parsed.data; }
  return out;
}

/** The counts for the target role at one company, or null when none have been gathered. */
export async function companyBaseline(deps: Pick<HiredDeps, 'settings' | 'targets'>, ownerId: OwnerId, company: string): Promise<CompanyBaseline | null> {
  const target = await deps.targets.get(ownerId);
  if (!target || companyKey(company) === '') return null;
  return (await keptCompanies(deps, ownerId))[keptKey(company, target.title)] ?? null;
}

/** The companies (by key) the target role's counts are held for, with how many people each is of (0 when too few showed the job). */
export async function gatheredCompanies(deps: Pick<HiredDeps, 'settings' | 'targets'>, ownerId: OwnerId): Promise<Map<string, number>> {
  const target = await deps.targets.get(ownerId);
  if (!target) return new Map();
  const suffix = `|${searchKey(target.title)}`;
  return new Map(Object.entries(await keptCompanies(deps, ownerId)).filter(([k]) => k.endsWith(suffix)).map(([k, v]) => [k.slice(0, -suffix.length), v.stats?.people ?? 0]));
}

export interface CompanyPeopleState {
  baseline: CompanyBaseline | null;
  lines: string[];
  role: string;
  /** The name as the search will send it: the spelling most of the user's listings use. */
  company: string;
  blocked: string;
  limit: number;
  minPeople: number;
}

async function companyState(deps: HiredDeps, ownerId: OwnerId, company: string): Promise<CompanyPeopleState & { target: Target | undefined }> {
  const wanted = companyKey(company);
  const [baseline, target, listings, key] = await Promise.all([companyBaseline(deps, ownerId, company), deps.targets.get(ownerId), deps.listings.list(ownerId), deps.hasBrightDataKey(ownerId)]);
  // Only a company in the user's own listings can be asked about, under the name those listings give it.
  const spellings = new Map<string, number>();
  for (const l of listings) if (companyKey(l.company) === wanted && wanted !== '') spellings.set(l.company.trim(), (spellings.get(l.company.trim()) ?? 0) + 1);
  const name = [...spellings].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))[0]?.[0] ?? '';
  const fresh = baseline !== null && baseline.method === BASELINE_METHOD && deps.clock().getTime() - new Date(baseline.ranAt).getTime() < REUSE_DAYS * 86_400_000;
  const blocked = !key
    ? 'Save a Bright Data key on the Setup page first.'
    : !target
      ? 'Set your target role first.'
      : name === ''
        ? 'You hold no listings for this company, so there is nothing to search by.'
        : fresh
          ? `Gathered on ${baseline!.ranAt.slice(0, 10)}. The data behind it changes monthly, so it is not bought again within ${REUSE_DAYS} days.`
          : '';
  return { baseline, lines: baseline?.stats ? baselineLines(baseline.stats) : [], role: target?.title ?? '', company: name || company.trim().slice(0, 160), blocked, limit: PROBE_LIMIT, minPeople: MIN_PEOPLE, target };
}

export async function getCompanyPeople(deps: HiredDeps, ownerId: OwnerId, company: string): Promise<CompanyPeopleState> {
  const { target: _target, ...state } = await companyState(deps, ownerId, company);
  return state;
}

/** One request for one company on the user's click: at most ${PROBE_LIMIT} profiles, reduced to counts kept under that company. */
export async function runCompanyPeople(deps: HiredDeps, ownerId: OwnerId, company: string): Promise<CompanyPeopleState> {
  const state = await companyState(deps, ownerId, company);
  if (state.blocked !== '' || !state.target) throw new CoreError('invalid_settings', state.blocked || 'Set your target role first.');
  const baseline: CompanyBaseline = { ...(await buy(deps, state.target, [state.company])), company: state.company };
  const kept = await keptCompanies(deps, ownerId);
  kept[keptKey(state.company, state.target.title)] = baseline;
  const newest = Object.entries(kept).sort((a, b) => b[1].ranAt.localeCompare(a[1].ranAt)).slice(0, MAX_KEPT);
  await deps.settings.set(ownerId, COMPANY_KEY, Object.fromEntries(newest), deps.clock());
  return getCompanyPeople(deps, ownerId, company);
}
