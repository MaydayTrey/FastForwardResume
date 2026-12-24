import { MAX_LISTING_TEXT } from '@ffr/records';
import type { Board, CollectionReport, Listing, SourceResult, StarterList } from '@ffr/records';
import { CoreError } from '../errors.ts';
import type { Clock, OwnerId, SecretStore } from '../ports.ts';
import { normaliseText } from '../resume/resume.ts';
import type { TargetRepository } from '../roles/ports.ts';
import { titlesToSearch } from '../roles/target.ts';
import { companyKey } from '../tracker/naming.ts';
import { fitsTarget, titleMatches, usStatus } from './classify.ts';
import { getSourceKeyStatus } from './sourceKeys.ts';
import { STARTER_LIST } from './starterCompanies.ts';
import { listingKey } from './intake.ts';
import type { BoardRepository, ListingRepository } from './ports.ts';
import {
  ADZUNA_PAGE,
  adzunaUrl,
  boardUrl,
  himalayasUrl,
  parseBoardUrl,
  readAdzuna,
  readBoard,
  readHimalayas,
  readUsajobs,
  readWorkdayJob,
  readWorkdayList,
  SOURCE_NAMES,
  USAJOBS_PAGE,
  usajobsUrl,
  WORKDAY_PAGE,
  workdayJobUrl,
  workdayListUrl,
  workdaySearch,
} from './sources.ts';
import type { HttpJson, SourceListing } from './sources.ts';

export interface CollectDeps {
  listings: ListingRepository;
  boards: BoardRepository;
  targets: TargetRepository;
  http: HttpJson;
  /** Only to learn which search sites have a key saved; the keys themselves are added by the shell. */
  secrets: SecretStore;
  clock: Clock;
  newId(): string;
}

export const MAX_BOARDS = 120;
/** The most listings one run adds, so a broad title cannot flood the collection or the cost of reading it. */
export const MAX_ADDED_PER_RUN = 150;
const MAX_SEARCH_TITLES = 4;
const HIMALAYAS_PAGES = 2;
const WORKDAY_PAGES = 2;
/** The most job pages opened on one Workday site in one run; each is a separate request. */
export const MAX_WORKDAY_JOBS = 15;
const KEYED_PAGES = 2;

const nameOf = (tenant: string) => tenant.replace(/[-_]+/g, ' ').replace(/\b[a-z]/g, (c) => c.toUpperCase());

const failure = (err: unknown) => (err instanceof Error ? err.message : 'The source could not be reached.').slice(0, 240);

export function listBoards(deps: Pick<CollectDeps, 'boards'>, ownerId: OwnerId): Promise<Board[]> {
  return deps.boards.list(ownerId);
}

/**
 * RR-10: add an employer's job board from its careers-page address. The board
 * is read once to confirm it exists before it is saved.
 */
export async function addBoard(deps: CollectDeps, ownerId: OwnerId, address: string): Promise<Board> {
  const parsed = parseBoardUrl(address);
  if (!parsed) {
    throw new CoreError(
      'invalid_board',
      'That address is not a job board this app can read. Use a careers page on boards.greenhouse.io, jobs.lever.co, jobs.ashbyhq.com or a Workday site such as company.wd1.myworkdayjobs.com/Careers.',
    );
  }
  const existing = await deps.boards.list(ownerId);
  if (existing.some((b) => b.source === parsed.source && b.token.toLowerCase() === parsed.token.toLowerCase())) {
    throw new CoreError('duplicate_board', 'You have already added that company.');
  }
  if (existing.length >= MAX_BOARDS) throw new CoreError('invalid_board', `You can add up to ${MAX_BOARDS} companies.`);
  let company: string | undefined;
  try {
    if (parsed.source === 'workday') {
      // A Workday site that exists answers a search, even with nothing open.
      const list = obj(await deps.http.getJson(workdayListUrl(parsed.token), workdaySearch('', 1)));
      if (!Array.isArray(list.jobPostings)) throw new Error('That address did not answer like a Workday careers site.');
      company = nameOf(parsed.token.split('.')[0]!);
    } else {
      company = readBoard(parsed.source, parsed.token, await deps.http.getJson(boardUrl(parsed.source, parsed.token)))[0]?.company;
    }
  } catch (err) {
    throw new CoreError('source_unavailable', `That job board could not be read (${failure(err)}). Check the address and try again.`);
  }
  const board: Board = {
    id: deps.newId(),
    source: parsed.source,
    token: parsed.token,
    company: (company ?? parsed.token).slice(0, 160),
    addedAt: deps.clock().toISOString(),
    lastFetchedAt: null,
  };
  await deps.boards.create(ownerId, board);
  return board;
}

export async function removeBoard(deps: Pick<CollectDeps, 'boards'>, ownerId: OwnerId, boardId: string): Promise<void> {
  if (!(await deps.boards.get(ownerId, boardId))) throw new CoreError('not_found', 'That company was not found.');
  await deps.boards.delete(ownerId, boardId);
}

const obj = (value: unknown): Record<string, unknown> => (value !== null && typeof value === 'object' && !Array.isArray(value) ? (value as Record<string, unknown>) : {});

const sameBoard = (a: { source: string; token: string }, b: { source: string; token: string }) => a.source === b.source && a.token.toLowerCase() === b.token.toLowerCase();

/** The starter list of employers, marked with the ones the user already has. */
export async function getStarterList(deps: Pick<CollectDeps, 'boards'>, ownerId: OwnerId): Promise<StarterList> {
  const existing = await deps.boards.list(ownerId);
  return {
    name: STARTER_LIST.name,
    note: STARTER_LIST.note,
    readable: STARTER_LIST.readable.map((entry) => ({ ...entry, added: existing.some((b) => sameBoard(b, entry)) })),
    pasteOnly: STARTER_LIST.pasteOnly,
  };
}

/**
 * Adds every readable employer on the starter list that the user does not
 * have yet. The boards were confirmed when the list was built, so none is
 * fetched here; a board that has since gone is reported by the next collection.
 */
export async function addStarterCompanies(deps: Pick<CollectDeps, 'boards' | 'clock' | 'newId'>, ownerId: OwnerId): Promise<{ added: number; boards: Board[] }> {
  const existing = await deps.boards.list(ownerId);
  const missing = STARTER_LIST.readable.filter((entry) => !existing.some((b) => sameBoard(b, entry)));
  if (existing.length + missing.length > MAX_BOARDS) {
    throw new CoreError('invalid_board', `Adding the starter list would pass the limit of ${MAX_BOARDS} companies. Remove some first.`);
  }
  const addedAt = deps.clock().toISOString();
  for (const entry of missing) {
    await deps.boards.create(ownerId, { id: deps.newId(), source: entry.source, token: entry.token, company: entry.company, addedAt, lastFetchedAt: null });
  }
  return { added: missing.length, boards: await deps.boards.list(ownerId) };
}

const sameJob = (company: string, title: string) => `${companyKey(company)}|${title.toLowerCase().replace(/\s+/g, ' ').trim()}`;

/**
 * RR-10: collect active listings for the target's titles from every source,
 * keep the ones that fit the target's level, employment type and arrangement,
 * and store each with its source, link and fetch date. A source that fails is
 * reported and does not stop the others.
 */
export async function collectListings(deps: CollectDeps, ownerId: OwnerId): Promise<CollectionReport> {
  const target = await deps.targets.get(ownerId);
  if (!target) throw new CoreError('target_missing', 'Set your target role first, so the app knows which listings to collect.');
  const titles = titlesToSearch(target);
  const now = deps.clock().toISOString();
  const held = await deps.listings.list(ownerId);
  const jobs = new Set(held.map((l) => sameJob(l.company, l.title)));
  const sources: SourceResult[] = [];
  let added = 0;

  const take = async (rows: SourceListing[], result: SourceResult) => {
    result.fetched += rows.length;
    for (const row of rows) {
      if (!fitsTarget(row, target, titles)) continue;
      result.matched += 1;
      const text = normaliseText(row.text).slice(0, MAX_LISTING_TEXT);
      const listing: Listing = {
        id: deps.newId(),
        title: row.title.slice(0, 160),
        company: row.company.slice(0, 160),
        link: row.link,
        location: row.location.slice(0, 160),
        arrangement: row.arrangement,
        text,
        origin: 'collected',
        sourceFileName: '',
        source: row.source,
        applyLink: row.applyLink,
        postedOn: row.postedOn,
        level: row.level,
        employmentType: row.employmentType,
        addedAt: now,
      };
      const key = listingKey(listing);
      // The same job can arrive from an employer board and a search site; the first copy is kept.
      const job = sameJob(listing.company, listing.title);
      if (jobs.has(job) || (await deps.listings.findByKey(ownerId, key))) {
        result.duplicates += 1;
        continue;
      }
      if (added >= MAX_ADDED_PER_RUN) continue;
      await deps.listings.create(ownerId, listing, key);
      jobs.add(job);
      result.added += 1;
      added += 1;
    }
  };

  // Employer boards first: they are the publisher's own copy.
  for (const board of await deps.boards.list(ownerId)) {
    const result: SourceResult = { source: board.source, label: board.company, fetched: 0, matched: 0, added: 0, duplicates: 0, error: '' };
    try {
      if (board.source === 'workday') {
        // Workday is searched by title; only jobs whose name fits are opened for their full text.
        const seen = new Set<string>();
        const wanted: { path: string }[] = [];
        for (const title of titles.slice(0, MAX_SEARCH_TITLES)) {
          for (let page = 1; page <= WORKDAY_PAGES; page += 1) {
            const { rows } = readWorkdayList(await deps.http.getJson(workdayListUrl(board.token), workdaySearch(title, page)));
            for (const row of rows) {
              if (seen.has(row.path)) continue;
              seen.add(row.path);
              result.fetched += 1;
              if (titleMatches(row.title, titles) && usStatus(row.location) !== 'no' && !jobs.has(sameJob(board.company, row.title))) wanted.push(row);
            }
            if (rows.length < WORKDAY_PAGE) break;
          }
        }
        const opened: SourceListing[] = [];
        for (const row of wanted.slice(0, MAX_WORKDAY_JOBS)) {
          const job = readWorkdayJob(board.token, board.company, row.path, await deps.http.getJson(workdayJobUrl(board.token, row.path)));
          if (job) opened.push(job);
        }
        result.fetched -= opened.length;
        await take(opened, result);
      } else {
        await take(readBoard(board.source, board.token, await deps.http.getJson(boardUrl(board.source, board.token))), result);
      }
      await deps.boards.markFetched(ownerId, board.id, now);
    } catch (err) {
      result.error = failure(err);
    }
    sources.push(result);
  }

  // Himalayas covers remote roles only, so it is asked only when the target accepts remote work.
  if (target.arrangements.includes('remote')) {
    const result: SourceResult = { source: 'himalayas', label: SOURCE_NAMES.himalayas, fetched: 0, matched: 0, added: 0, duplicates: 0, error: '' };
    try {
      for (const title of titles.slice(0, MAX_SEARCH_TITLES)) {
        for (let page = 1; page <= HIMALAYAS_PAGES; page += 1) {
          const rows = readHimalayas(await deps.http.getJson(himalayasUrl(title, target, page)));
          await take(rows, result);
          if (rows.length < 20) break;
        }
      }
    } catch (err) {
      result.error = failure(err);
    }
    sources.push(result);
  }

  // USAJOBS and Adzuna are asked only when the user has saved a key for them.
  const keys = await getSourceKeyStatus(deps.secrets, ownerId);
  if (keys.usajobs.configured) {
    const result: SourceResult = { source: 'usajobs', label: SOURCE_NAMES.usajobs, fetched: 0, matched: 0, added: 0, duplicates: 0, error: '' };
    try {
      for (const title of titles.slice(0, MAX_SEARCH_TITLES)) {
        for (let page = 1; page <= KEYED_PAGES; page += 1) {
          const rows = readUsajobs(await deps.http.getJson(usajobsUrl(title, target, page)), target.employmentType === 'internship');
          await take(rows, result);
          if (rows.length < USAJOBS_PAGE) break;
        }
      }
    } catch (err) {
      result.error = failure(err);
    }
    sources.push(result);
  }
  if (keys.adzuna.configured) {
    const result: SourceResult = { source: 'adzuna', label: SOURCE_NAMES.adzuna, fetched: 0, matched: 0, added: 0, duplicates: 0, error: '' };
    try {
      for (const title of titles.slice(0, MAX_SEARCH_TITLES)) {
        for (let page = 1; page <= KEYED_PAGES; page += 1) {
          const rows = readAdzuna(await deps.http.getJson(adzunaUrl(title, target, page)));
          await take(rows, result);
          if (rows.length < ADZUNA_PAGE) break;
        }
      }
    } catch (err) {
      result.error = failure(err);
    }
    sources.push(result);
  }

  return { ranAt: now, titles, sources, added, reachedLimit: added >= MAX_ADDED_PER_RUN };
}
