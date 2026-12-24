import type { Arrangement, BoardSource, EmploymentType, ExperienceLevel, ListingSource, Target } from '@ffr/records';
import { classifyLevel, classifyType, usStatus } from './classify.ts';
import { guessArrangement, htmlToText } from './parse.ts';

/**
 * The listing sources chosen by the RR-0 spike that need no key: employer
 * boards on Greenhouse, Lever and Ashby, and the Himalayas search for remote
 * roles. Each adapter builds a request address and turns the answer into one
 * common shape. Nothing here touches the network; a shell does that.
 */

/** Fetches a public JSON document. Implemented by a shell, which also paces and caches requests. */
export interface HttpJson {
  getJson(url: string): Promise<unknown>;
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
  himalayas: 'Himalayas',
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
  return undefined;
}

export function boardUrl(source: BoardSource, token: string): string {
  const t = encodeURIComponent(token);
  if (source === 'greenhouse') return `https://boards-api.greenhouse.io/v1/boards/${t}/jobs?content=true`;
  if (source === 'lever') return `https://api.lever.co/v0/postings/${t}?mode=json`;
  return `https://api.ashbyhq.com/posting-api/job-board/${t}`;
}

/** The address of the board as a person would open it. */
export function boardPage(source: BoardSource, token: string): string {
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
export function readBoard(source: BoardSource, token: string, json: unknown): SourceListing[] {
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
