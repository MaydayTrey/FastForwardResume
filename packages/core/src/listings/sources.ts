import type { Arrangement, BoardSource, EmploymentType, ExperienceLevel, ListingSource, Target } from '@ffr/records';
import { classifyLevel, classifyType, usStatus } from './classify.ts';
import { guessArrangement, htmlToText } from './parse.ts';

/**
 * The listing sources chosen by the RR-0 spike that need no key: employer
 * boards on Greenhouse, Lever and Ashby, and the Himalayas search for remote
 * roles. Each adapter builds a request address and turns the answer into one
 * common shape. Nothing here touches the network; a shell does that.
 */

/**
 * Fetches a JSON document. Implemented by a shell, which also paces and caches
 * requests and adds the user's key for the sources that need one. With a
 * `body` the request is a POST of that JSON.
 */
export interface HttpJson {
  /**
   * `keep` says how long an earlier answer may be reused: 'day' (the default),
   * 'long' for a page that does not change, such as one job's description,
   * 'fresh' to ask again now, or 'never' for an answer that must not be
   * written to disk at all (it may describe people).
   */
  getJson(url: string, body?: unknown, keep?: 'day' | 'long' | 'fresh' | 'never'): Promise<unknown>;
}

export interface SourceListing {
  source: ListingSource;
  sourceListingId: string;
  title: string;
  company: string;
  link: string;
  applyLink: string;
  location: string;
  us: 'yes' | 'no' | 'unknown';
  arrangement: Arrangement | null;
  employmentType: EmploymentType | null;
  level: ExperienceLevel | null;
  text: string;
  postedOn: string | null;
}

export const SOURCE_NAMES: Record<ListingSource, string> = {
  user: 'Added by you',
  greenhouse: 'Greenhouse',
  lever: 'Lever',
  ashby: 'Ashby',
  workday: 'Workday',
  usajobs: 'USAJOBS',
  adzuna: 'Adzuna',
  himalayas: 'Himalayas',
  linkedin: 'LinkedIn (through Bright Data)',
  simplify: 'Simplify’s public lists',
  indeed: 'Indeed (through Bright Data)',
};

type Json = Record<string, unknown>;
const obj = (value: unknown): Json => (value !== null && typeof value === 'object' && !Array.isArray(value) ? (value as Json) : {});
const arr = (value: unknown): unknown[] => (Array.isArray(value) ? value : []);
const str = (value: unknown): string => (typeof value === 'string' ? value.trim() : typeof value === 'number' ? String(value) : '');
const webLink = (value: unknown): string => (/^https?:\/\/\S+$/i.test(str(value)) ? str(value).slice(0, 600) : '');
const day = (value: unknown): string | null => {
  const date = typeof value === 'number' ? new Date(value < 1e11 ? value * 1000 : value) : new Date(str(value));
  return str(value) !== '' && !Number.isNaN(date.getTime()) ? date.toISOString().slice(0, 10) : null;
};
const plain = (html: string): string => htmlToText(html).text;

const ARRANGEMENTS: Record<string, Arrangement> = { remote: 'remote', hybrid: 'hybrid', onsite: 'on_site', 'on-site': 'on_site', on_site: 'on_site' };
const arrangementOf = (stated: string, location: string): Arrangement | null =>
  ARRANGEMENTS[stated.toLowerCase().replace(/\s+/g, '')] ?? (/\bremote\b/i.test(location) ? 'remote' : /\bhybrid\b/i.test(location) ? 'hybrid' : null);

const TOKEN = /^[A-Za-z0-9][A-Za-z0-9_.-]{0,118}$/;

/**
 * Recognises an employer's careers-page address on a supported board service,
 * for example https://boards.greenhouse.io/acme or https://jobs.lever.co/acme/123.
 */
export function parseBoardUrl(input: string): { source: BoardSource; token: string } | undefined {
  let url: URL;
  try {
    url = new URL(/^https?:\/\//i.test(input.trim()) ? input.trim() : `https://${input.trim()}`);
  } catch {
    return undefined;
  }
  const host = url.hostname.toLowerCase();
  const parts = url.pathname.split('/').filter(Boolean);
  const pick = (source: BoardSource, token: string | undefined | null) => (token && TOKEN.test(token) ? { source, token } : undefined);
  if (/^(boards|job-boards)(\.eu)?\.greenhouse\.io$/.test(host)) {
    return pick('greenhouse', parts[0] === 'embed' ? url.searchParams.get('for') : parts[0]);
  }
  if (host === 'boards-api.greenhouse.io') return pick('greenhouse', parts[2]);
  if (/^jobs(\.eu)?\.lever\.co$/.test(host)) return pick('lever', parts[0]);
  if (host === 'jobs.ashbyhq.com') return pick('ashby', parts[0] && decodeURIComponent(parts[0]));
  const workday = /^([a-z0-9-]+)\.(wd\d{1,3})\.myworkdayjobs\.com$/.exec(host);
  if (workday) {
    // The address may carry a language first, as in /en-US/External.
    const site = parts.find((p) => !/^[a-z]{2}-[A-Za-z]{2}$/.test(p));
    return site && /^[A-Za-z0-9_-]{1,80}$/.test(site) && site !== 'wday' ? { source: 'workday', token: `${workday[1]}.${workday[2]}.${site}` } : undefined;
  }
  return undefined;
}

export function boardUrl(source: BoardSource, token: string): string {
  if (source === 'workday') return workdayListUrl(token);
  const t = encodeURIComponent(token);
  if (source === 'greenhouse') return `https://boards-api.greenhouse.io/v1/boards/${t}/jobs?content=true`;
  if (source === 'lever') return `https://api.lever.co/v0/postings/${t}?mode=json`;
  return `https://api.ashbyhq.com/posting-api/job-board/${t}`;
}

/** The address of the board as a person would open it. */
export function boardPage(source: BoardSource, token: string): string {
  if (source === 'workday') {
    const w = workdayParts(token);
    return `https://${w.host}/${w.site}`;
  }
  const t = encodeURIComponent(token);
  return source === 'greenhouse' ? `https://boards.greenhouse.io/${t}` : source === 'lever' ? `https://jobs.lever.co/${t}` : `https://jobs.ashbyhq.com/${t}`;
}

// An internship is an entry-level role whatever else the listing leaves unsaid.
const internsAreEntry = (row: SourceListing): SourceListing => (row.employmentType === 'internship' && row.level === null ? { ...row, level: 'entry' } : row);

const nameFromToken = (token: string) => token.replace(/[-_.]+/g, ' ').replace(/\b[a-z]/g, (c) => c.toUpperCase());

function greenhouse(json: unknown, token: string): SourceListing[] {
  return arr(obj(json).jobs).map((raw) => {
    const job = obj(raw);
    const title = str(job.title);
    const location = [str(obj(job.location).name), ...arr(job.offices).map((o) => str(obj(o).name))].filter(Boolean).join('; ');
    // The description arrives as HTML with its markup escaped, so it is unescaped and then stripped.
    const text = plain(plain(str(job.content)));
    return {
      source: 'greenhouse',
      sourceListingId: str(job.id),
      title,
      company: str(job.company_name) || nameFromToken(token),
      link: webLink(job.absolute_url),
      applyLink: '',
      location: str(obj(job.location).name),
      us: usStatus(location),
      arrangement: arrangementOf('', str(obj(job.location).name)) ?? guessArrangement(text.slice(0, 3000)),
      employmentType: classifyType(title),
      level: classifyLevel(title, text),
      text,
      postedOn: day(job.first_published ?? job.updated_at),
    };
  });
}

function lever(json: unknown, token: string): SourceListing[] {
  return arr(json).map((raw) => {
    const job = obj(raw);
    const categories = obj(job.categories);
    const title = str(job.text);
    const location = str(categories.location);
    const country = str(job.country).toUpperCase();
    const lists = arr(job.lists).map((l) => `${str(obj(l).text)}\n${plain(str(obj(l).content).replace(/<li>/gi, '\n<li>'))}`);
    const text = [str(job.descriptionPlain) || plain(str(job.description)), ...lists, str(job.additionalPlain)].filter(Boolean).join('\n\n');
    return {
      source: 'lever',
      sourceListingId: str(job.id),
      title,
      company: nameFromToken(token),
      link: webLink(job.hostedUrl),
      applyLink: webLink(job.applyUrl),
      location,
      us: country === 'US' ? 'yes' : country !== '' ? 'no' : usStatus(location),
      arrangement: arrangementOf(str(job.workplaceType), location),
      employmentType: classifyType(title, str(categories.commitment)),
      level: classifyLevel(title, text),
      text,
      postedOn: day(job.createdAt),
    };
  });
}

function ashby(json: unknown, token: string): SourceListing[] {
  return arr(obj(json).jobs)
    .map(obj)
    .filter((job) => job.isListed !== false)
    .map((job) => {
      const title = str(job.title);
      const location = str(job.location);
      const country = str(obj(obj(job.address).postalAddress).addressCountry);
      const text = str(job.descriptionPlain) || plain(str(job.descriptionHtml));
      const type = str(job.employmentType).replace(/([a-z])([A-Z])/g, '$1 $2');
      return {
        source: 'ashby',
        sourceListingId: str(job.id),
        title,
        company: nameFromToken(token),
        link: webLink(job.jobUrl),
        applyLink: webLink(job.applyUrl),
        location,
        us: country !== '' ? usStatus(country) === 'yes' ? 'yes' : 'no' : usStatus(location),
        arrangement: job.isRemote === true ? 'remote' : arrangementOf(str(job.workplaceType), location),
        employmentType: classifyType(title, type),
        level: classifyLevel(title, text),
        text,
        postedOn: day(job.publishedAt),
      };
    });
}

/** Turns one employer board's answer into listings. Rows without a title or link are dropped. */
export function readBoard(source: Exclude<BoardSource, 'workday'>, token: string, json: unknown): SourceListing[] {
  const rows = source === 'greenhouse' ? greenhouse(json, token) : source === 'lever' ? lever(json, token) : ashby(json, token);
  return rows.filter((row) => row.title !== '' && row.link !== '').map(internsAreEntry);
}

const HIMALAYAS_TYPE: Partial<Record<EmploymentType, string>> = { internship: 'Intern', part_time: 'Part Time', full_time: 'Full Time' };

/** Himalayas lists remote jobs only, 20 to a page. */
export function himalayasUrl(title: string, target: Pick<Target, 'level' | 'employmentType'>, page: number): string {
  const params = new URLSearchParams({ q: title, country: 'US' });
  if (target.level === 'entry') params.set('seniority', 'Entry-level');
  const type = HIMALAYAS_TYPE[target.employmentType];
  if (type) params.set('employment_type', type);
  if (page > 1) params.set('page', String(page));
  return `https://himalayas.app/jobs/api/search?${params.toString()}`;
}

const HIMALAYAS_LEVEL: [RegExp, ExperienceLevel][] = [
  [/entry/i, 'entry'],
  [/junior/i, 'junior'],
  [/mid/i, 'mid'],
  [/senior|lead|manager|director|executive|principal/i, 'senior'],
];

export function readHimalayas(json: unknown): SourceListing[] {
  return arr(obj(json).jobs)
    .map(obj)
    .map((job): SourceListing => {
      const title = str(job.title);
      const places = arr(job.locationRestrictions).map(str).filter(Boolean);
      const text = plain(str(job.description));
      const seniority = arr(job.seniority).map(str);
      // The lowest level named is the one that decides whether a newcomer can apply.
      const stated = HIMALAYAS_LEVEL.find(([pattern]) => seniority.some((s) => pattern.test(s)))?.[1] ?? null;
      const link = webLink(job.applicationLink) || webLink(job.guid);
      return {
        source: 'himalayas',
        sourceListingId: str(job.guid) || link,
        title,
        company: str(job.companyName),
        // Himalayas' terms require that Apply uses the link it supplies.
        link,
        applyLink: link,
        location: places.length > 0 ? places.slice(0, 4).join(', ') : 'Remote',
        us: places.length === 0 ? 'unknown' : places.some((p) => usStatus(p) === 'yes') ? 'yes' : 'no',
        arrangement: 'remote',
        employmentType: classifyType(title, str(job.employmentType)),
        level: classifyLevel(title, '', '') ?? stated ?? classifyLevel('', text),
        text,
        postedOn: day(job.pubDate),
      };
    })
    .filter((row) => row.title !== '' && row.link !== '' && row.company !== '')
    .map(internsAreEntry);
}

// ---- Workday -----------------------------------------------------------------
// A company's Workday careers site answers a title search with a page of job
// names, and gives each job's full text on a second request. The address is
// kept as "company.wdN.site", for example "intel.wd1.External".

export const WORKDAY_PAGE = 20;

function workdayParts(token: string): { host: string; tenant: string; site: string } {
  const match = /^([a-z0-9-]+)\.(wd\d{1,3})\.([A-Za-z0-9_-]{1,80})$/.exec(token);
  if (!match) throw new Error('That is not a Workday careers address.');
  return { host: `${match[1]}.${match[2]}.myworkdayjobs.com`, tenant: match[1]!, site: match[3]! };
}

export function workdayListUrl(token: string): string {
  const w = workdayParts(token);
  return `https://${w.host}/wday/cxs/${w.tenant}/${w.site}/jobs`;
}

export function workdaySearch(title: string, page: number): { appliedFacets: Record<string, never>; limit: number; offset: number; searchText: string } {
  return { appliedFacets: {}, limit: WORKDAY_PAGE, offset: (page - 1) * WORKDAY_PAGE, searchText: title };
}

export interface WorkdayRow {
  title: string;
  path: string;
  location: string;
  /** Workday says only roughly when: "Posted 14 Days Ago". Null when it does not say. */
  postedDaysAgo: number | null;
}

function daysAgo(text: string): number | null {
  if (/today|just posted/i.test(text)) return 0;
  if (/yesterday/i.test(text)) return 1;
  const match = /(\d+)\+?\s*days?\s*ago/i.exec(text);
  return match ? Number(match[1]) : null;
}

/** The address of a Workday job as a person would open it. */
export function workdayJobPage(token: string, path: string): string {
  const w = workdayParts(token);
  return `https://${w.host}/${w.site}${path}`;
}

export function readWorkdayList(json: unknown): { total: number; rows: WorkdayRow[] } {
  const rows = arr(obj(json).jobPostings)
    .map(obj)
    .map((job) => ({ title: str(job.title), path: str(job.externalPath), location: str(job.locationsText), postedDaysAgo: daysAgo(str(job.postedOn)) }))
    .filter((row) => row.title !== '' && /^\/job\/[A-Za-z0-9_.~%\/-]+$/.test(row.path) && !row.path.includes('..'));
  const total = obj(json).total;
  return { total: typeof total === 'number' ? total : rows.length, rows };
}

export function workdayJobUrl(token: string, path: string): string {
  const w = workdayParts(token);
  return `https://${w.host}/wday/cxs/${w.tenant}/${w.site}${path}`;
}

export function readWorkdayJob(token: string, company: string, path: string, json: unknown): SourceListing | undefined {
  const w = workdayParts(token);
  const job = obj(obj(json).jobPostingInfo);
  const title = str(job.title);
  const location = str(job.location);
  const country = str(obj(obj(job.jobRequisitionLocation).country).alpha2Code).toUpperCase();
  const countryName = str(obj(job.country).descriptor);
  const text = plain(str(job.jobDescription));
  if (title === '') return undefined;
  return internsAreEntry({
    source: 'workday',
    sourceListingId: str(job.jobReqId) || path,
    title,
    company,
    // Built from the search result, so a job already held is recognised before it is opened again.
    link: `https://${w.host}/${w.site}${path}`,
    applyLink: '',
    location,
    us: country === 'US' ? 'yes' : country !== '' ? 'no' : countryName !== '' ? (usStatus(countryName) === 'yes' ? 'yes' : 'no') : usStatus(location),
    arrangement: arrangementOf(str(job.remoteType), location) ?? guessArrangement(text.slice(0, 3000)),
    employmentType: classifyType(title, str(job.timeType)),
    level: classifyLevel(title, text),
    text,
    postedOn: day(job.startDate),
  });
}

// ---- USAJOBS -----------------------------------------------------------------
// Federal jobs. Needs the user's own free key; the shell adds it to the request.

export const USAJOBS_PAGE = 50;

export function usajobsUrl(title: string, target: Pick<Target, 'employmentType' | 'arrangements'>, page: number): string {
  const params = new URLSearchParams({ Keyword: title, ResultsPerPage: String(USAJOBS_PAGE), Page: String(page), Fields: 'Full' });
  // Federal internships are the jobs open to students.
  if (target.employmentType === 'internship') params.set('HiringPath', 'student');
  if (target.employmentType === 'full_time') params.set('PositionScheduleTypeCode', '1');
  if (target.employmentType === 'part_time') params.set('PositionScheduleTypeCode', '2');
  if (target.arrangements.length === 1 && target.arrangements[0] === 'remote') params.set('RemoteIndicator', 'True');
  return `https://data.usajobs.gov/api/Search?${params.toString()}`;
}

const lines = (value: unknown): string => (Array.isArray(value) ? value.map(str).filter(Boolean).join('\n') : str(value));
// General Schedule pay grades stand in for level when the wording does not say.
const gradeLevel = (grade: number): ExperienceLevel => (grade <= 7 ? 'entry' : grade <= 9 ? 'junior' : grade <= 12 ? 'mid' : 'senior');

/** `students` is true when the search asked only for jobs open to students. */
export function readUsajobs(json: unknown, students: boolean): SourceListing[] {
  return arr(obj(obj(json).SearchResult).SearchResultItems)
    .map(obj)
    .map((item): SourceListing => {
      const job = obj(item.MatchedObjectDescriptor);
      const details = obj(obj(job.UserArea).Details);
      const title = str(job.PositionTitle);
      const places = arr(job.PositionLocation).map(obj);
      const sections: [string, unknown][] = [
        ['Summary', details.JobSummary],
        ['Duties', details.MajorDuties],
        ['Qualifications', job.QualificationSummary],
        ['Education', details.Education],
        ['Requirements', details.Requirements],
      ];
      const text = sections
        .map(([label, value]) => [label, plain(lines(value))] as const)
        .filter(([, value]) => value !== '')
        .map(([label, value]) => `${label}\n${value}`)
        .join('\n\n');
      const schedule = arr(job.PositionSchedule).map((s) => str(obj(s).Name)).join(' ');
      const isGs = arr(job.JobGrade).some((g) => str(obj(g).Code).toUpperCase() === 'GS');
      const low = Number(str(details.LowGrade));
      const location = str(job.PositionLocationDisplay);
      return {
        source: 'usajobs',
        sourceListingId: str(item.MatchedObjectId) || str(job.PositionID),
        title,
        company: str(job.OrganizationName) || str(job.DepartmentName),
        link: webLink(job.PositionURI),
        applyLink: webLink(arr(job.ApplyURI)[0]),
        location,
        us: places.some((p) => /united states/i.test(str(p.CountryCode))) ? 'yes' : places.length > 0 ? 'no' : usStatus(location),
        arrangement: arrangementOf('', location) ?? guessArrangement(text.slice(0, 3000)),
        employmentType: students ? 'internship' : classifyType(title, schedule),
        level: classifyLevel(title, text) ?? (isGs && Number.isFinite(low) && low > 0 ? gradeLevel(low) : null),
        text,
        postedOn: day(job.PublicationStartDate),
      };
    })
    .filter((row) => row.title !== '' && row.link !== '' && row.company !== '')
    .map(internsAreEntry);
}

// ---- Adzuna ------------------------------------------------------------------
// Cross-employer search. Needs the user's own free key; the shell adds it.
// Adzuna gives only the opening of each description, and its terms require
// that the listing links back to Adzuna, so these are for finding jobs and are
// not read for requirements.

export const ADZUNA_PAGE = 50;

export function adzunaUrl(title: string, target: Pick<Target, 'employmentType'>, page: number): string {
  const params = new URLSearchParams({ results_per_page: String(ADZUNA_PAGE), what: title, 'content-type': 'application/json' });
  if (target.employmentType === 'full_time') params.set('full_time', '1');
  return `https://api.adzuna.com/v1/api/jobs/us/search/${page}?${params.toString()}`;
}

export function readAdzuna(json: unknown): SourceListing[] {
  return arr(obj(json).results)
    .map(obj)
    .map((job): SourceListing => {
      // Adzuna marks the words that matched the search; the marks are dropped.
      const title = str(job.title).replace(/<[^>]*>/g, '').replace(/\s+/g, ' ').trim();
      const text = plain(str(job.description));
      const location = str(obj(job.location).display_name);
      const link = webLink(job.redirect_url);
      return {
        source: 'adzuna',
        sourceListingId: str(job.id) || link,
        title,
        company: str(obj(job.company).display_name),
        link,
        applyLink: link,
        location,
        // This is Adzuna's US index.
        us: 'yes',
        arrangement: arrangementOf('', `${title} ${location}`) ?? guessArrangement(text),
        employmentType: classifyType(title, str(job.contract_time).replace(/_/g, ' ')),
        level: classifyLevel(title, text),
        text,
        postedOn: day(job.created),
      };
    })
    .filter((row) => row.title !== '' && row.link !== '' && row.company !== '')
    .map(internsAreEntry);
}

// ---- LinkedIn postings through Bright Data -----------------------------------
//
// Bright Data is a paid service that gathers public LinkedIn job pages. A
// search is started, collected in the background on their side, and then
// downloaded. Every posting returned is charged to the user's account, so each
// search is capped. Request and answer shapes are from docs.brightdata.com as
// read on 24 December 2026.

const BRIGHTDATA = 'https://api.brightdata.com/datasets/v3';
const LINKEDIN_DATASET = 'gd_lpfll7v5hcqtkxl6l';
/** The most postings asked for per job title, unless the user chooses more. */
export const LINKEDIN_LIMIT = 50;
export const LINKEDIN_MAX_LIMIT = 250;

export const linkedinTriggerUrl = (): string => `${BRIGHTDATA}/trigger?dataset_id=${LINKEDIN_DATASET}&notify=false&include_errors=true&type=discover_new&discover_by=keyword`;

/**
 * One search for all the titles. Level, type and remote filters are no longer
 * honoured by this search, so those are judged here from each posting.
 * `alreadyHeld` are LinkedIn job numbers not to return (and so not to pay for) again.
 */
export function linkedinSearch(titles: string[], target: Pick<Target, 'location'>, alreadyHeld: string[], limit = LINKEDIN_LIMIT): unknown {
  return {
    input: titles.map((title) => ({
      location: target.location || 'United States',
      // Quotation marks ask for the exact phrase.
      keyword: `"${title.replace(/"/g, '')}"`,
      country: 'US',
      time_range: 'Past month',
      company: '',
      location_radius: '',
      selective_search: true,
      ...(alreadyHeld.length > 0 ? { jobs_to_not_include: alreadyHeld } : {}),
    })),
    limit_per_input: Math.min(Math.max(1, Math.round(limit)), LINKEDIN_MAX_LIMIT),
  };
}

/** The number Bright Data gives a search; it is asked for again by this number. */
export function readBrightDataTrigger(json: unknown): string {
  const id = str(obj(json).snapshot_id);
  return /^[A-Za-z0-9_-]{4,80}$/.test(id) ? id : '';
}
export const brightDataProgressUrl = (snapshot: string): string => `${BRIGHTDATA}/progress/${snapshot}`;
export const brightDataSnapshotUrl = (snapshot: string): string => `${BRIGHTDATA}/snapshot/${snapshot}?format=json`;

/** `empty` is a search that finished and found nothing, which is not a failure. */
export function readBrightDataProgress(json: unknown): { state: 'working' | 'ready' | 'empty' | 'failed'; message: string } {
  const status = str(obj(json).status).toLowerCase();
  const message = str(obj(json).error_message).slice(0, 200);
  if (status === 'ready') return { state: 'ready', message: '' };
  if (status === 'failed' || status === 'canceled') return { state: /no data found|snapshot is empty/i.test(message) ? 'empty' : 'failed', message };
  return { state: 'working', message: '' };
}

/** The LinkedIn job number in a posting's address, such as 4012345678. */
export function linkedinJobId(link: string): string {
  return /linkedin\.com\/jobs\/view\/(?:[^/?#]*-)?(\d{6,})/i.exec(link)?.[1] ?? '';
}

const LINKEDIN_LEVELS: Record<string, string> = { internship: 'internship', 'entry level': 'entry level', associate: 'associate', director: 'director', executive: 'executive' };

/** Null means the download was not ready; an array is the postings, without the ones that failed. */
export function readLinkedin(json: unknown): SourceListing[] | null {
  if (!Array.isArray(json)) return null;
  return json
    .map(obj)
    .filter((job) => str(job.error) === '' && str(job.error_code) === '')
    .map((job): SourceListing => {
      const title = str(job.job_title).replace(/\s+/g, ' ');
      // LinkedIn's page ends the text with its own "Show more Show less" buttons.
      const text = (str(job.job_summary) || plain(str(job.job_description_formatted))).replace(/\s*Show more\s*Show less\s*$/i, '').trim();
      const location = str(job.job_location);
      // The address without its tracking part.
      const link = webLink(str(job.url).split('?')[0]);
      const country = str(job.country_code).toUpperCase();
      // "Mid-Senior level" covers too much to mean anything, so it is left to the title and text.
      const stated = LINKEDIN_LEVELS[str(job.job_seniority_level).toLowerCase()] ?? '';
      return {
        source: 'linkedin',
        sourceListingId: str(job.job_posting_id) || link,
        title,
        company: str(job.company_name),
        link,
        applyLink: webLink(job.apply_link) || link,
        location,
        us: country === 'US' ? 'yes' : country !== '' ? 'no' : usStatus(location),
        arrangement: arrangementOf('', `${title} ${location}`) ?? guessArrangement(text),
        employmentType: classifyType(title, str(job.job_employment_type).replace(/-/g, ' ')),
        level: classifyLevel(title, text, stated),
        text,
        postedOn: day(job.job_posted_date),
      };
    })
    .filter((row) => row.title !== '' && row.link !== '' && row.company !== '')
    .map(internsAreEntry);
}

// ---- Simplify's public lists of internships and new-graduate jobs ------------
//
// Simplify keeps two public lists on GitHub, updated through the day, each
// with a data file: employer, title, places, dates and the employer's own
// apply address. There is no job text. The repositories carry no licence; the
// owner chose on 24 December 2026 to read them for personal local use.
// The internship repository is named for its season and changes each year.

export type SimplifyList = 'internships' | 'new-grad';
const SIMPLIFY_REPOS: Record<SimplifyList, string> = { internships: 'Summer2027-Internships', 'new-grad': 'New-Grad-Positions' };
export const simplifyListUrl = (list: SimplifyList): string => `https://raw.githubusercontent.com/SimplifyJobs/${SIMPLIFY_REPOS[list]}/dev/.github/scripts/listings.json`;
export const simplifyPage = (list: SimplifyList): string => `https://github.com/SimplifyJobs/${SIMPLIFY_REPOS[list]}`;

/** What is kept as a listing's text when only the list entry is known. Too short to be read for requirements. */
export const SIMPLIFY_NO_TEXT = 'Found on Simplify’s public list. The description is on the employer’s page; open the link to read it.';

/** An address without the parts added to track where a visitor came from. */
function withoutTracking(link: string): string {
  try {
    const url = new URL(link);
    for (const name of [...url.searchParams.keys()]) if (/^(utm_|ref$|src$|source$|gh_src$)/i.test(name)) url.searchParams.delete(name);
    return url.toString();
  } catch {
    return link;
  }
}

export function readSimplify(json: unknown, list: SimplifyList): SourceListing[] {
  return arr(json)
    .map(obj)
    .filter((job) => job.active === true && job.is_visible !== false)
    .map((job): SourceListing => {
      const title = str(job.title).replace(/\s+/g, ' ');
      const places = arr(job.locations).map(str).filter(Boolean);
      const link = webLink(withoutTracking(str(job.url)));
      const us = places.map(usStatus);
      const posted = typeof job.date_posted === 'number' && job.date_posted > 0 ? new Date(job.date_posted * 1000).toISOString().slice(0, 10) : null;
      return {
        source: 'simplify',
        sourceListingId: str(job.id) || link,
        title,
        company: str(job.company_name),
        link,
        applyLink: link,
        location: places.join('; ').slice(0, 160),
        us: us.includes('yes') ? 'yes' : us.length > 0 && us.every((u) => u === 'no') ? 'no' : 'unknown',
        arrangement: arrangementOf('', `${title} ${places.join(' ')}`),
        // The list an entry is on says what kind of job it is.
        employmentType: list === 'internships' ? 'internship' : 'full_time',
        level: 'entry',
        text: SIMPLIFY_NO_TEXT,
        postedOn: posted,
      };
    })
    .filter((row) => row.title !== '' && row.link !== '' && row.company !== '');
}

/** The part of a Workday job address after the site name, if it is one. */
export function workdayPathOf(link: string): string {
  try {
    const path = /\/job\/.+$/.exec(new URL(link).pathname)?.[0] ?? '';
    return /^\/job\/[A-Za-z0-9_.~%\/-]+$/.test(path) && !path.includes('..') ? path : '';
  } catch {
    return '';
  }
}

/** The number or code that names one job in a Greenhouse, Lever or Ashby address. */
export function jobCodeOf(link: string): string {
  try {
    const url = new URL(link);
    const parts = url.pathname.split('/').filter(Boolean);
    return [url.searchParams.get('gh_jid') ?? '', ...parts.reverse()].find((p) => /^\d{5,}$/.test(p) || /^[0-9a-f]{8}-[0-9a-f-]{27}$/i.test(p)) ?? '';
  } catch {
    return '';
  }
}

// ---- Indeed postings through Bright Data -------------------------------------
//
// The same paid service and the same start, wait and download steps as for
// LinkedIn. Input and output names are from Bright Data's scraper catalogue
// (docs.brightdata.com/scrapers/gd_l4dx9j9sscpvs7no2.json) as read on 25
// December 2026. The catalogue gives no example of the search address for
// Indeed, so 'discover_by=keyword' follows the LinkedIn search; the first real
// run will show whether that and the cap hold. Every posting returned is charged.

const INDEED_DATASET = 'gd_l4dx9j9sscpvs7no2';
const cap = (limit: number) => Math.min(Math.max(1, Math.round(limit)), LINKEDIN_MAX_LIMIT);

/** The cap is sent twice: for each title in the body, and for the whole search in the address. */
export const indeedTriggerUrl = (titles: number, limit = LINKEDIN_LIMIT): string =>
  `${BRIGHTDATA}/trigger?dataset_id=${INDEED_DATASET}&notify=false&include_errors=true&type=discover_new&discover_by=keyword&limit_multiple_results=${cap(limit) * Math.max(1, titles)}`;

/** One search for all the titles. `recentOnly` asks for the last week, once Indeed postings are already held, so fewer are paid for twice. */
export function indeedSearch(titles: string[], target: Pick<Target, 'location'>, recentOnly: boolean, limit = LINKEDIN_LIMIT): unknown {
  return {
    input: titles.map((title) => ({
      country: 'US',
      domain: 'indeed.com',
      keyword_search: title.replace(/"/g, ''),
      location: target.location || 'United States',
      date_posted: recentOnly ? 'Last 7 days' : '',
      posted_by: '',
      location_radius: '',
    })),
    limit_per_input: cap(limit),
  };
}

/** The job key in an Indeed address, such as a4d97fa27223cc84. */
export function indeedJobKey(link: string): string {
  return /indeed\.com\/.*[?&]jk=([a-z0-9]{8,32})/i.exec(link)?.[1] ?? '';
}

/** Null means the download was not ready; an array is the postings, without the ones that failed or have closed. */
export function readIndeed(json: unknown): SourceListing[] | null {
  if (!Array.isArray(json)) return null;
  return json
    .map(obj)
    .filter((job) => str(job.error) === '' && job.is_expired !== true)
    .map((job): SourceListing => {
      const title = str(job.job_title).replace(/\s+/g, ' ');
      const text = (str(job.description_text) || plain(str(job.job_description_formatted)) || str(job.description)).trim();
      const location = str(job.location);
      const id = str(job.jobid) || indeedJobKey(str(job.url));
      // The address is rebuilt from the job key, without tracking parts.
      const link = id ? `https://www.indeed.com/viewjob?jk=${id}` : webLink(job.url);
      const country = str(job.country).toUpperCase();
      return {
        source: 'indeed',
        sourceListingId: id || link,
        title,
        company: str(job.company_name),
        link,
        applyLink: webLink(job.apply_link) || link,
        location,
        us: country === 'US' ? 'yes' : country !== '' ? 'no' : usStatus(location),
        arrangement: arrangementOf('', `${title} ${location} ${str(job.job_location)}`) ?? guessArrangement(text),
        employmentType: classifyType(title, str(job.job_type).replace(/-/g, ' ')),
        level: classifyLevel(title, text, ''),
        text,
        postedOn: day(job.date_posted_parsed) ?? day(job.date_posted),
      };
    })
    .filter((row) => row.title !== '' && row.link !== '' && row.company !== '');
}
