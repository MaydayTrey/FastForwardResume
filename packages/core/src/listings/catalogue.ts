import type { Board, CatalogueJob } from '@ffr/records';
import type { Clock, OwnerId } from '../ports.ts';
import type { BoardRepository, CatalogueRepository } from './ports.ts';
import { readWorkdayList, WORKDAY_PAGE, workdayListUrl, workdaySearch } from './sources.ts';
import type { HttpJson } from './sources.ts';

/**
 * The catalogue: every open job at each Workday company, by name, place and
 * rough posting date. Building it takes many slow requests, so the user
 * starts it on purpose and leaves it running. Once a company is catalogued,
 * collecting for any job title asks that company nothing except for the
 * pages of the few jobs that fit.
 */

export interface CatalogueDeps {
  boards: BoardRepository;
  catalogue: CatalogueRepository;
  http: HttpJson;
  clock: Clock;
}

/** Workday shows at most this many jobs for one site, 20 to a page. */
export const MAX_CATALOGUE_PAGES = 100;
/** A refresh looks only at the newest pages; Workday lists new jobs near the top. */
export const REFRESH_PAGES = 3;

const failure = (err: unknown) => (err instanceof Error ? err.message : 'The source could not be reached.').slice(0, 240);

function toJobs(rows: ReturnType<typeof readWorkdayList>['rows'], now: Date): CatalogueJob[] {
  return rows.map((row) => ({
    path: row.path.slice(0, 400),
    title: row.title.slice(0, 200),
    location: row.location.slice(0, 200),
    postedOn: row.postedDaysAgo === null ? null : new Date(now.getTime() - row.postedDaysAgo * 86_400_000).toISOString().slice(0, 10),
    firstSeenAt: now.toISOString(),
  }));
}

/**
 * Reads a company's whole job list, page by page. Returns how many jobs were
 * seen and whether the end was reached; only then are closed jobs dropped.
 */
async function readAll(deps: CatalogueDeps, ownerId: OwnerId, board: Board, maxPages: number, keep: 'day' | 'fresh', shouldStop?: () => boolean): Promise<{ seen: number; complete: boolean }> {
  const now = deps.clock();
  let seen = 0;
  let total = Infinity;
  for (let page = 1; page <= maxPages; page += 1) {
    if (shouldStop?.()) return { seen, complete: false };
    const list = readWorkdayList(await deps.http.getJson(workdayListUrl(board.token), workdaySearch('', page), keep));
    // Only the first page says how many jobs there are.
    if (page === 1) total = list.total;
    await deps.catalogue.save(ownerId, board.id, toJobs(list.rows, now), now.toISOString());
    seen += list.rows.length;
    if (list.rows.length < WORKDAY_PAGE || page * WORKDAY_PAGE >= total) return { seen, complete: true };
  }
  return { seen, complete: maxPages >= MAX_CATALOGUE_PAGES };
}

/** Adds jobs posted since the catalogue was built, by reading the newest pages again. Nothing is dropped. */
export async function refreshCatalogue(deps: CatalogueDeps, ownerId: OwnerId, board: Board): Promise<void> {
  await readAll(deps, ownerId, board, REFRESH_PAGES, 'fresh');
}

export interface CatalogueProgress {
  done: number;
  total: number;
  current: string;
  jobs: number;
  failed: { company: string; error: string }[];
}

export interface CatalogueRun {
  onProgress?(progress: CatalogueProgress): void;
  /** Asked between pages; true ends the run. A company cut short is done again next time. */
  shouldStop?(): boolean;
}

/**
 * Catalogues every Workday company the user has added. Companies never
 * catalogued go first, then the ones catalogued longest ago. A page read in
 * the last day is not asked for again, so a run that was stopped picks up
 * where it left off.
 */
export async function buildCatalogue(deps: CatalogueDeps, ownerId: OwnerId, run: CatalogueRun = {}): Promise<CatalogueProgress & { stopped: boolean }> {
  const boards = (await deps.boards.list(ownerId)).filter((b) => b.source === 'workday').sort((a, b) => (a.indexedAt ?? '').localeCompare(b.indexedAt ?? ''));
  const progress: CatalogueProgress = { done: 0, total: boards.length, current: '', jobs: 0, failed: [] };
  const report = () => run.onProgress?.({ ...progress, failed: [...progress.failed] });
  let stopped = false;
  for (const board of boards) {
    if (run.shouldStop?.()) {
      stopped = true;
      break;
    }
    progress.current = board.company;
    report();
    const startedAt = deps.clock().toISOString();
    try {
      const { seen, complete } = await readAll(deps, ownerId, board, MAX_CATALOGUE_PAGES, 'day', run.shouldStop);
      progress.jobs += seen;
      if (!complete) {
        stopped = true;
        break;
      }
      // Jobs that were in the catalogue but not in this full pass have closed.
      const remaining = await deps.catalogue.removeUnseen(ownerId, board.id, startedAt);
      await deps.boards.markIndexed(ownerId, board.id, startedAt, remaining);
    } catch (err) {
      progress.failed.push({ company: board.company, error: failure(err) });
    }
    progress.done += 1;
  }
  progress.current = '';
  report();
  return { ...progress, stopped };
}
