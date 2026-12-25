import { MAX_LISTING_TEXT } from '@ffr/records';
import type { Board, CollectionReport, Listing, SourceResult, StarterList } from '@ffr/records';
import { CoreError } from '../errors.ts';
import { searchKey } from './searches.ts';
import type { Clock, OwnerId, SecretStore, SettingsRepository } from '../ports.ts';
import { normaliseText } from '../resume/resume.ts';
import type { TargetRepository } from '../roles/ports.ts';
import { titlesToSearch } from '../roles/target.ts';
import { companyKey } from '../tracker/naming.ts';
import { fitsTarget, titleMatches, usStatus } from './classify.ts';
import { getSourceKeyStatus } from './sourceKeys.ts';
import { STARTER_LISTS } from './starterCompanies.ts';
import { listingKey } from './intake.ts';
import { refreshCatalogue } from './catalogue.ts';
import type { BoardRepository, CatalogueRepository, ListingRepository } from './ports.ts';
import {
  ADZUNA_PAGE,
  adzunaUrl,
  jobCodeOf,
  readSimplify,
  simplifyListUrl,
  workdayPathOf,
  brightDataProgressUrl,
  brightDataSnapshotUrl,
  linkedinJobId,
  indeedSearch,
  indeedTriggerUrl,
  readIndeed,
  linkedinSearch,
  linkedinTriggerUrl,
  readBrightDataProgress,
  readBrightDataTrigger,
  readLinkedin,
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
  workdayJobPage,
  workdayJobUrl,
  workdayListUrl,
  workdaySearch,
} from './sources.ts';
import type { HttpJson, SimplifyList, SourceListing, WorkdayRow } from './sources.ts';

export interface CollectDeps {
  listings: ListingRepository;
  boards: BoardRepository;
  catalogue: CatalogueRepository;
  targets: TargetRepository;
  http: HttpJson;
  /** Remembers a paid search that has not finished. Without it, a run relies on the fetcher's one-day memory alone. */
  settings?: SettingsRepository;
  /** Only to learn which search sites have a key saved; the keys themselves are added by the shell. */
  secrets: SecretStore;
  clock: Clock;
  newId(): string;
}

export const MAX_BOARDS = 300;
/** The most listings one run adds, so a broad title cannot flood the collection or the cost of reading it. */
export const MAX_ADDED_PER_RUN = 150;
// Every title the user chose for the target is searched on every source: a title that is
// never searched can never be found. The target allows at most thirteen.
const HIMALAYAS_PAGES = 2;
const WORKDAY_PAGES = 2;
/** The most job pages opened on one Workday site in one run; each is a separate request. */
export const MAX_WORKDAY_JOBS = 15;
const KEYED_PAGES = 2;
/** How many times Bright Data is asked whether a search has finished (a few seconds apart), and how many held postings it is told to skip. */
const BRIGHTDATA_POLLS = 300;
/** Where searches Bright Data has not finished are remembered, so the next run picks them up and none is paid for twice. */
const PENDING_KEY = 'pendingSearches';
interface PendingSearch {
  snapshot: string;
  startedAt: string;
  key: string;
}
/** How many employer pages one run opens to fetch the text of jobs found on Simplify's lists. */
const MAX_SIMPLIFY_OPENED = 40;
const MAX_LINKEDIN_EXCLUDED = 2000;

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
    indexedAt: null,
    indexedJobs: 0,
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

/** The starter lists of employers, each marked with the companies the user already has. */
export async function getStarterLists(deps: Pick<CollectDeps, 'boards'>, ownerId: OwnerId): Promise<StarterList[]> {
  const existing = await deps.boards.list(ownerId);
  return STARTER_LISTS.map((list) => ({
    id: list.id,
    name: list.name,
    note: list.note,
    readable: list.readable.map((entry) => ({ ...entry, added: existing.some((b) => sameBoard(b, entry)) })),
    pasteOnly: list.pasteOnly,
  }));
}

/**
 * Adds every readable employer on one starter list that the user does not
 * have yet. The boards were confirmed when the list was built, so none is
 * fetched here; a board that has since gone is reported by the next collection.
 */
export async function addStarterCompanies(deps: Pick<CollectDeps, 'boards' | 'clock' | 'newId'>, ownerId: OwnerId, listId: string): Promise<{ added: number; boards: Board[] }> {
  const list = STARTER_LISTS.find((l) => l.id === listId);
  if (!list) throw new CoreError('not_found', 'That starter list was not found.');
  const existing = await deps.boards.list(ownerId);
  const missing = list.readable.filter((entry) => !existing.some((b) => sameBoard(b, entry)));
  if (existing.length + missing.length > MAX_BOARDS) {
    throw new CoreError('invalid_board', `Adding this list would pass the limit of ${MAX_BOARDS} companies. Remove some first.`);
  }
  const addedAt = deps.clock().toISOString();
  for (const entry of missing) {
    await deps.boards.create(ownerId, { id: deps.newId(), source: entry.source, token: entry.token, company: entry.company, addedAt, lastFetchedAt: null, indexedAt: null, indexedJobs: 0 });
  }
  return { added: missing.length, boards: await deps.boards.list(ownerId) };
}

/**
 * Removes many companies in one step: those of one starter list, or every
 * company when no list is named. A company's catalogue goes with it.
 */
export async function removeBoards(deps: Pick<CollectDeps, 'boards'>, ownerId: OwnerId, listId: string | null): Promise<{ removed: number; boards: Board[] }> {
  const list = listId === null ? undefined : STARTER_LISTS.find((l) => l.id === listId);
  if (listId !== null && !list) throw new CoreError('not_found', 'That starter list was not found.');
  const going = (await deps.boards.list(ownerId)).filter((board) => !list || list.readable.some((entry) => sameBoard(board, entry)));
  for (const board of going) await deps.boards.delete(ownerId, board.id);
  return { removed: going.length, boards: await deps.boards.list(ownerId) };
}

const sameJob = (company: string, title: string) => `${companyKey(company)}|${title.toLowerCase().replace(/\s+/g, ' ').trim()}`;

/** What a run reports while it is under way. */
export interface CollectProgress {
  done: number;
  total: number;
  current: string;
  added: number;
  sources: SourceResult[];
}

export interface CollectRun {
  /** Keep only listings posted within this many days; a listing with no date is kept. */
  postedWithinDays?: number | null;
  /** Ask every source again now. Jobs already opened are still not opened again. */
  refresh?: boolean;
  /** False leaves out Workday companies that have not been catalogued, which are slow to search. */
  includeWorkday?: boolean;
  /** The most LinkedIn postings to ask for, for each title. Each one returned is charged to the user. */
  linkedinLimit?: number;
  /** Also ask Bright Data for Indeed postings, capped like LinkedIn. Each one returned is charged to the user. */
  includeIndeed?: boolean;
  /** For an internship target, also keep full-time jobs that are plainly entry-level or junior. */
  entryLevelToo?: boolean;
  /** Only these sources are asked; left out, every source that applies. "boards" is Greenhouse, Lever and Ashby. */
  sources?: string[];
  /** False leaves Simplify's public lists out of the run. */
  simplify?: boolean;
  onProgress?(progress: CollectProgress): void;
  /** Asked between sources; true ends the run with what it has. */
  shouldStop?(): boolean;
}

/**
 * RR-10: collect active listings for the target's titles from every source,
 * keep the ones that fit the target's level, employment type and arrangement,
 * and store each with its source, link and fetch date. A source that fails is
 * reported and does not stop the others.
 *
 * Nothing is asked twice without need: an answer from the last day is reused
 * unless the run is a refresh, a Workday job that was opened once is kept for
 * good, and a job already held is never opened again.
 */
export async function collectListings(deps: CollectDeps, ownerId: OwnerId, run: CollectRun = {}): Promise<CollectionReport> {
  const target = await deps.targets.get(ownerId);
  if (!target) throw new CoreError('target_missing', 'Set your target role first, so the app knows which listings to collect.');
  const titles = titlesToSearch(target);
  const started = deps.clock();
  const now = started.toISOString();
  const keep = run.refresh ? 'fresh' : 'day';
  const oldest = run.postedWithinDays ? new Date(started.getTime() - run.postedWithinDays * 86_400_000).toISOString().slice(0, 10) : null;
  const held = await deps.listings.list(ownerId);
  const jobs = new Set(held.map((l) => sameJob(l.company, l.title)));
  // A job already held that this search finds again belongs to this search now.
  const search = target.title.slice(0, 160);
  const elsewhere = new Map(held.filter((l) => l.search !== '' && searchKey(l.search) !== searchKey(search)).map((l) => [sameJob(l.company, l.title), l.id]));
  const links = new Set(held.map((l) => l.link).filter(Boolean));
  const sources: SourceResult[] = [];
  let added = 0;
  let stopped = false;
  // What the run is doing right now, in words for the page, told to the caller each time it changes.
  let total = 0;
  let current = '';
  const emit = () => run.onProgress?.({ done: sources.length, total, current, added, sources: [...sources] });
  const say = (text: string) => {
    current = text.slice(0, 160);
    emit();
  };

  const take = async (rows: SourceListing[], result: SourceResult) => {
    result.fetched += rows.length;
    for (const row of rows) {
      if (!fitsTarget(row, target, titles, run.entryLevelToo === true)) continue;
      if (oldest && row.postedOn !== null && row.postedOn < oldest) continue;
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
        search,
      };
      const key = listingKey(listing);
      // The same job can arrive from an employer board and a search site; the first copy is kept.
      const job = sameJob(listing.company, listing.title);
      if (jobs.has(job) || (await deps.listings.findByKey(ownerId, key))) {
        const moved = elsewhere.get(job);
        if (moved) {
          await deps.listings.setSearch(ownerId, moved, search);
          elsewhere.delete(job);
        }
        result.duplicates += 1;
        continue;
      }
      if (added >= MAX_ADDED_PER_RUN) continue;
      await deps.listings.create(ownerId, listing, key);
      jobs.add(job);
      links.add(listing.link);
      result.added += 1;
      added += 1;
      emit();
    }
  };

  const readWorkday = async (board: Board, result: SourceResult) => {
    // Only jobs whose name fits, and that are not held yet, are opened for their full text.
    const seen = new Set<string>();
    const wanted: { path: string }[] = [];
    const consider = (row: WorkdayRow) => {
      if (seen.has(row.path)) return;
      seen.add(row.path);
      result.fetched += 1;
      if (!titleMatches(row.title, titles) || usStatus(row.location) === 'no') return;
      if (run.postedWithinDays && row.postedDaysAgo !== null && row.postedDaysAgo > run.postedWithinDays) return;
      if (links.has(workdayJobPage(board.token, row.path)) || jobs.has(sameJob(board.company, row.title))) {
        result.matched += 1;
        result.duplicates += 1;
        return;
      }
      wanted.push(row);
    };
    if (board.indexedAt) {
      // Every job here is already catalogued, so the titles are matched without asking the company.
      // A refresh looks at the newest few pages first.
      say(`Checking the catalogue of ${board.company} for your titles`);
      if (run.refresh) await refreshCatalogue(deps, ownerId, board);
      for (const job of await deps.catalogue.list(ownerId, board.id)) {
        consider({ title: job.title, path: job.path, location: job.location, postedDaysAgo: job.postedOn ? Math.max(0, Math.round((started.getTime() - new Date(job.postedOn).getTime()) / 86_400_000)) : null });
      }
    } else {
      // Not catalogued: the company's site is searched for each title.
      for (const title of titles) {
        say(`Searching ${board.company} (Workday) for “${title}”`);
        for (let page = 1; page <= WORKDAY_PAGES; page += 1) {
          const { rows } = readWorkdayList(await deps.http.getJson(workdayListUrl(board.token), workdaySearch(title, page), keep));
          rows.forEach(consider);
          if (rows.length < WORKDAY_PAGE) break;
        }
      }
    }
    const opened: SourceListing[] = [];
    if (wanted.length > 0) say(`Opening ${Math.min(wanted.length, MAX_WORKDAY_JOBS)} matching ${wanted.length === 1 ? 'job' : 'jobs'} at ${board.company}`);
    for (const row of wanted.slice(0, MAX_WORKDAY_JOBS)) {
      // A job's page is kept once read, so it is never asked for twice.
      const job = readWorkdayJob(board.token, board.company, row.path, await deps.http.getJson(workdayJobUrl(board.token, row.path), undefined, 'long'));
      if (job) opened.push(job);
    }
    result.fetched -= opened.length;
    await take(opened, result);
  };

  const wants = (source: string) => !run.sources || run.sources.includes(source);
  const searches: { source: 'himalayas' | 'usajobs' | 'adzuna' | 'linkedin' | 'simplify' | 'indeed'; start?(): Promise<void>; read(result: SourceResult): Promise<void> }[] = [];
  // Himalayas covers remote roles only, so it is asked only when the target accepts remote work.
  if (target.arrangements.includes('remote') && wants('himalayas')) {
    searches.push({
      source: 'himalayas',
      read: async (result) => {
        for (const title of titles) {
          say(`Searching Himalayas for “${title}”`);
          for (let page = 1; page <= HIMALAYAS_PAGES; page += 1) {
            const rows = readHimalayas(await deps.http.getJson(himalayasUrl(title, target, page), undefined, keep));
            await take(rows, result);
            if (rows.length < 20) break;
          }
        }
      },
    });
  }
  // USAJOBS and Adzuna are asked only when the user has saved a key for them.
  const keys = await getSourceKeyStatus(deps.secrets, ownerId);
  if (keys.usajobs.configured && wants('usajobs')) {
    searches.push({
      source: 'usajobs',
      read: async (result) => {
        for (const title of titles) {
          say(`Searching USAJOBS for “${title}”`);
          for (let page = 1; page <= KEYED_PAGES; page += 1) {
            const rows = readUsajobs(await deps.http.getJson(usajobsUrl(title, target, page), undefined, keep), target.employmentType === 'internship');
            await take(rows, result);
            if (rows.length < USAJOBS_PAGE) break;
          }
        }
      },
    });
  }
  if (keys.adzuna.configured && wants('adzuna')) {
    searches.push({
      source: 'adzuna',
      read: async (result) => {
        for (const title of titles) {
          say(`Searching Adzuna for “${title}”`);
          for (let page = 1; page <= KEYED_PAGES; page += 1) {
            const rows = readAdzuna(await deps.http.getJson(adzunaUrl(title, target, page), undefined, keep));
            await take(rows, result);
            if (rows.length < ADZUNA_PAGE) break;
          }
        }
      },
    });
  }

  // Simplify's public lists name jobs and where to apply, with no text. For each entry that fits,
  // the text is fetched from the employer's own feed when it is one this app reads.
  const simplifyLists: SimplifyList[] =
    target.employmentType === 'internship'
      ? ['internships', ...(run.entryLevelToo ? (['new-grad'] as const) : [])]
      : target.employmentType === 'full_time' && (target.level === 'entry' || target.level === 'junior')
        ? ['new-grad']
        : [];
  if (simplifyLists.length > 0 && run.simplify !== false && wants('simplify')) {
    searches.push({
      source: 'simplify',
      read: async (result) => {
        let opened = 0;
        for (const list of simplifyLists) {
          say(`Reading Simplify’s public list of ${list === 'internships' ? 'internships' : 'new-graduate jobs'}`);
          const rows = readSimplify(await deps.http.getJson(simplifyListUrl(list), undefined, keep), list);
          result.fetched += rows.length;
          const ready: SourceListing[] = [];
          for (const row of rows) {
            if (run.shouldStop?.()) break;
            if (!fitsTarget(row, target, titles, run.entryLevelToo === true)) continue;
            if (oldest && row.postedOn !== null && row.postedOn < oldest) continue;
            if (links.has(row.link) || jobs.has(sameJob(row.company, row.title))) {
              result.matched += 1;
              result.duplicates += 1;
              continue;
            }
            const board = parseBoardUrl(row.link);
            if (!board) {
              // Not an employer system this app reads: kept as a link to follow.
              ready.push(row);
              continue;
            }
            // One request each, and Workday is slow, so only so many are opened in a run; the rest wait for the next.
            if (opened >= MAX_SIMPLIFY_OPENED) continue;
            opened += 1;
            say(`Fetching the description of “${row.title}” at ${row.company}`);
            try {
              let text = '';
              if (board.source === 'workday') {
                const path = workdayPathOf(row.link);
                text = path ? (readWorkdayJob(board.token, row.company, path, await deps.http.getJson(workdayJobUrl(board.token, path), undefined, 'long'))?.text ?? '') : '';
              } else {
                const code = jobCodeOf(row.link);
                const feed = readBoard(board.source, board.token, await deps.http.getJson(boardUrl(board.source, board.token), undefined, keep));
                text = (code ? feed.find((job) => job.link.includes(code) || job.sourceListingId === code) : undefined)?.text ?? '';
              }
              ready.push(text ? { ...row, text } : row);
            } catch {
              // The employer's site did not answer this time (Workday often refuses). Left for the next run.
            }
          }
          result.fetched -= ready.length;
          await take(ready, result);
        }
      },
    });
  }

  // ---- Bright Data: LinkedIn and Indeed ----
  // Both searches are started before anything else is read, so they run on Bright Data's side
  // while the rest of the run goes on. A search that has not finished when the run gives up
  // waiting is remembered and picked up by the next run: it is never started, and paid for, twice.
  const pendingSearches = async (): Promise<Record<string, PendingSearch>> => {
    const kept = await deps.settings?.get(ownerId, PENDING_KEY);
    return typeof kept === 'object' && kept !== null && !Array.isArray(kept) ? (kept as Record<string, PendingSearch>) : {};
  };
  const remember = async (source: string, search: PendingSearch | null) => {
    if (!deps.settings) return;
    const all = await pendingSearches();
    if (search) all[source] = search;
    else delete all[source];
    await deps.settings.set(ownerId, PENDING_KEY, all, deps.clock());
  };
  const clockTime = (iso: string) => iso.slice(11, 16);
  const brightData = (source: 'linkedin' | 'indeed', trigger: () => Promise<unknown>, read: (json: unknown) => SourceListing[] | null, most: number) => {
    const site = source === 'indeed' ? 'Indeed' : 'LinkedIn';
    // "the search" for LinkedIn, as before; "the Indeed search" for Indeed.
    const the = source === 'indeed' ? 'the Indeed search' : 'the search';
    const key = JSON.stringify([titles, target.location, run.linkedinLimit ?? null]);
    let snapshot = '';
    let since = '';
    let failed: unknown;
    searches.push({
      source,
      start: async () => {
        try {
          const held = (await pendingSearches())[source];
          if (held && held.key === key && /^[A-Za-z0-9_-]{4,80}$/.test(held.snapshot) && started.getTime() - Date.parse(held.startedAt) < 86_400_000) {
            snapshot = held.snapshot;
            since = held.startedAt;
            say(`Picking up the ${site} search started at ${clockTime(since)} UTC, not starting a new one`);
            return;
          }
          say(`Asking Bright Data to search ${site} for ${titles.length === 1 ? `“${titles[0]}”` : `your ${titles.length} titles`}`);
          snapshot = readBrightDataTrigger(await trigger());
          if (snapshot === '') throw new Error(`Bright Data did not start ${the}.`);
          await remember(source, { snapshot, startedAt: now, key });
        } catch (err) {
          failed = err;
        }
      },
      read: async (result) => {
        if (failed) throw failed;
        // The fetcher spaces these questions a few seconds apart.
        for (let asked = 0; ; asked += 1) {
          const progress = readBrightDataProgress(await deps.http.getJson(brightDataProgressUrl(snapshot), undefined, 'fresh'));
          if (progress.state === 'empty') return void (await remember(source, null));
          if (progress.state === 'failed') {
            await remember(source, null);
            throw new Error(`Bright Data could not finish ${the}${progress.message ? `: ${progress.message}` : '.'}`);
          }
          if (progress.state === 'ready') break;
          say(`Waiting for Bright Data to finish searching ${site}${since ? `, started at ${clockTime(since)} UTC` : ''} (asked ${asked + 1} ${asked === 0 ? 'time' : 'times'}; this can take several minutes)`);
          if (asked >= BRIGHTDATA_POLLS || run.shouldStop?.()) throw new Error(`Bright Data is still collecting${source === 'indeed' ? ' from Indeed' : ''}. Collect again in a few minutes; the same search is picked up, not started again.`);
        }
        const answer = await deps.http.getJson(brightDataSnapshotUrl(snapshot), undefined, 'long');
        const rows = read(answer);
        // An answer made only of failures is said, not shown as nothing found.
        const why = Array.isArray(answer) ? answer.map((row) => (typeof row === 'object' && row !== null && typeof (row as { error?: unknown }).error === 'string' ? (row as { error: string }).error : '')).find((e) => e !== '') : undefined;
        if (rows !== null && rows.length === 0 && why) {
          await remember(source, null);
          throw new Error(`Bright Data could not read ${site} for any of your titles, so nothing was returned (${why.replace(/https?:\/\/\S+/g, 'the page').slice(0, 160)}). This is on Bright Data’s side; try again another day or tick “Ask every source again now”.`);
        }
        if (rows === null) throw new Error(`Bright Data is still preparing the ${source === 'indeed' ? 'Indeed ' : ''}results. Collect again in a minute; the same search is picked up, not started again.`);
        await remember(source, null);
        // The cap is enforced here too: anything past it is dropped, whatever was sent.
        say(`Checking ${Math.min(rows.length, most)} ${site} ${rows.length === 1 ? 'posting' : 'postings'} against your target`);
        await take(rows.slice(0, most), result);
      },
    });
  };
  const perTitle = Math.min(Math.max(1, run.linkedinLimit ?? 50), 250);

  // LinkedIn is asked only when the user has saved a Bright Data key.
  if (keys.brightdata.configured && wants('linkedin')) {
    brightData(
      'linkedin',
      async () => {
        // Postings held since before today are named so they are not returned, and paid for, again.
        // Today's are left out of the list so that a second run today asks the same question and reuses the answer.
        const today = started.toISOString().slice(0, 10);
        const held = (await deps.listings.list(ownerId))
          .filter((l) => l.source === 'linkedin' && l.addedAt.slice(0, 10) < today)
          .map((l) => linkedinJobId(l.link))
          .filter((id) => id !== '')
          .sort()
          .slice(0, MAX_LINKEDIN_EXCLUDED);
        return deps.http.getJson(linkedinTriggerUrl(), linkedinSearch(titles, target, held, run.linkedinLimit), keep);
      },
      readLinkedin,
      Number.MAX_SAFE_INTEGER,
    );
  }

  // Indeed only when the user has a key and asked for it in this run.
  if (keys.brightdata.configured && run.includeIndeed === true && wants('indeed')) {
    brightData(
      'indeed',
      async () => {
        // Indeed cannot be told which postings are already held, so later runs ask for the last week only.
        const recentOnly = (await deps.listings.list(ownerId)).some((l) => l.source === 'indeed');
        return deps.http.getJson(indeedTriggerUrl(titles.length, run.linkedinLimit), indeedSearch(titles, target, recentOnly, run.linkedinLimit), keep);
      },
      readIndeed,
      perTitle * titles.length,
    );
  }

  // Companies not read for the longest go first, so a run that is stopped early still makes progress next time.
  const boards = [...(await deps.boards.list(ownerId))]
    // A catalogued Workday company is matched on this computer, so it is always read.
    .filter((board) => wants(board.source === 'workday' ? 'workday' : 'boards'))
    .filter((board) => run.includeWorkday !== false || board.source !== 'workday' || board.indexedAt !== null)
    .sort((a, b) => (a.lastFetchedAt ?? '').localeCompare(b.lastFetchedAt ?? ''));
  total = boards.length + searches.length;

  const readBoards = async (list: Board[]) => {
    for (const board of list) {
      if (stopped || run.shouldStop?.()) {
        stopped = true;
        break;
      }
      say(`Reading ${board.company} on ${SOURCE_NAMES[board.source]}`);
      const result: SourceResult = { source: board.source, label: board.company, fetched: 0, matched: 0, added: 0, duplicates: 0, error: '' };
      try {
        if (board.source === 'workday') await readWorkday(board, result);
        else await take(readBoard(board.source, board.token, await deps.http.getJson(boardUrl(board.source, board.token), undefined, keep)), result);
        await deps.boards.markFetched(ownerId, board.id, now);
      } catch (err) {
        result.error = failure(err);
      }
      sources.push(result);
    }
  };

  // Boards that answer in one request go first: they are the publisher's own copy.
  // Then the search sites, which are quick. Workday companies are slow, so they go
  // last and a long list of them does not hold up everything else.
  // Paid searches are started first so that they run while everything else is read.
  for (const search of searches) await search.start?.();

  await readBoards(boards.filter((board) => board.source !== 'workday'));

  for (const search of searches) {
    if (stopped || run.shouldStop?.()) {
      stopped = true;
      break;
    }
    say(`Searching ${SOURCE_NAMES[search.source]}`);
    const result: SourceResult = { source: search.source, label: SOURCE_NAMES[search.source], fetched: 0, matched: 0, added: 0, duplicates: 0, error: '' };
    try {
      await search.read(result);
    } catch (err) {
      result.error = failure(err);
    }
    sources.push(result);
  }

  await readBoards(boards.filter((board) => board.source === 'workday'));
  say('');

  return { ranAt: now, titles, sources, added, reachedLimit: added >= MAX_ADDED_PER_RUN, stopped };
}
