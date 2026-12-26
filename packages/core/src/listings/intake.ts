import { ArrangementSchema, ListingInputSchema, MAX_BATCH_LISTINGS, MAX_LISTING_TEXT } from '@ffr/records';
import type { Arrangement, Listing, ListingDraft, ListingImport, ListingInput } from '@ffr/records';
import { CoreError } from '../errors.ts';
import type { Clock, OwnerId } from '../ports.ts';
import type { TextExtractor } from '../resume/ports.ts';
import { detectKind, MAX_RESUME_BYTES, normaliseText } from '../resume/resume.ts';
import { companyKey } from '../tracker/naming.ts';
import type { TargetRepository } from '../roles/ports.ts';
import type { ListingRepository } from './ports.ts';
import { currentSearch } from './searches.ts';
import { guessArrangement, guessListing, htmlToText, parseBatch } from './parse.ts';

export interface ListingDeps {
  listings: ListingRepository;
  /** When given, a new listing is filed under the current target role. */
  targets?: TargetRepository;
  extractor: TextExtractor;
  clock: Clock;
  newId(): string;
}

const decode = (bytes: Uint8Array) => new TextDecoder('utf-8').decode(bytes);
const extensionOf = (fileName: string) => fileName.toLowerCase().split('.').pop() ?? '';
const BATCH_EXTENSIONS = new Set(['csv', 'json', 'jsonl', 'ndjson']);

function checkSize(bytes: Uint8Array): void {
  if (bytes.length > MAX_RESUME_BYTES) throw new CoreError('file_too_large', 'That file is larger than 5 MB.');
}

function draft(text: string, origin: ListingDraft['origin'], sourceFileName: string, pageTitle = ''): ListingDraft {
  const tidy = normaliseText(text).slice(0, MAX_LISTING_TEXT);
  if (tidy.length < 20) {
    throw new CoreError('no_text_found', 'No listing text was found. Paste the full text of the listing.');
  }
  return { ...guessListing(tidy, pageTitle), text: tidy, origin, sourceFileName };
}

/** RR-9: read pasted text into a listing for the user to check. Nothing is stored. */
export function draftListingFromText(text: string): ListingDraft {
  return draft(text, 'pasted', '');
}

/** RR-9: read one saved listing (a web page, PDF, Word or text file) for the user to check. */
export async function draftListingFromFile(
  deps: Pick<ListingDeps, 'extractor'>,
  file: { fileName: string; bytes: Uint8Array },
): Promise<ListingDraft> {
  checkSize(file.bytes);
  const fileName = file.fileName.slice(-255);
  const extension = extensionOf(fileName);
  if (BATCH_EXTENSIONS.has(extension)) {
    throw new CoreError('unsupported_file', 'That looks like a batch file of many listings. Use "Import a batch file" for it.');
  }
  if (extension === 'html' || extension === 'htm') {
    const page = htmlToText(decode(file.bytes));
    return draft(page.text, 'file', fileName, page.title);
  }
  const kind = detectKind(fileName, file.bytes);
  if (!kind) throw new CoreError('unsupported_file', 'Open a saved web page (.html), a PDF, a Word .docx file or a text file.');
  let text: string;
  try {
    text = await deps.extractor.extract(kind, file.bytes);
  } catch {
    throw new CoreError('unsupported_file', 'That file could not be read. It may be damaged or password-protected.');
  }
  return draft(text, 'file', fileName);
}

/** Two listings are the same if they share a link, or else a company, title and opening text. */
export function listingKey(listing: Pick<ListingInput, 'title' | 'company' | 'link' | 'text'>): string {
  // An Indeed address names the job in its query, which is otherwise dropped.
  const indeed = /indeed\.com\/.*[?&]jk=([a-z0-9]{8,32})/i.exec(listing.link)?.[1];
  if (indeed) return `link:indeed:${indeed.toLowerCase()}`;
  if (listing.link !== '') return `link:${listing.link.toLowerCase().replace(/[#?].*$/, '').replace(/\/+$/, '')}`.slice(0, 700);
  const squash = (value: string) => value.toLowerCase().replace(/\s+/g, ' ').trim();
  return `text:${companyKey(listing.company)}|${squash(listing.title)}|${squash(listing.text).slice(0, 200)}`;
}

async function store(deps: ListingDeps, ownerId: OwnerId, input: ListingInput): Promise<Listing | 'duplicate'> {
  const key = listingKey(input);
  if (await deps.listings.findByKey(ownerId, key)) return 'duplicate';
  const listing: Listing = {
    id: deps.newId(),
    ...input,
    source: 'user',
    applyLink: '',
    postedOn: null,
    level: null,
    employmentType: null,
    addedAt: deps.clock().toISOString(),
    search: await currentSearch(deps, ownerId),
  };
  await deps.listings.create(ownerId, listing, key);
  return listing;
}

/**
 * RR-43: save the listing on the page the person is viewing. The browser
 * helper sends the page's title, address and visible text; the fields are
 * guessed by rule as for pasted text. The app fetches nothing.
 */
export async function saveViewedPage(deps: ListingDeps, ownerId: OwnerId, page: { url: string; title: string; text: string }): Promise<{ listing: Listing | null; duplicate: boolean }> {
  const guess = draftListingFromText(page.text);
  // A page title is usually "Job title - Company" or "Job title at Company".
  const [first, ...rest] = page.title.split(/\s+[-|–—@]\s+|\s+at\s+/i).map((p) => p.trim()).filter(Boolean);
  const title = (guess.title || first || '').slice(0, 160);
  const company = (guess.company || rest[0] || '').slice(0, 160);
  if (title.length < 2 || company === '') throw new CoreError('invalid_listing', 'The job title or the company could not be read from this page. Add it by pasting on the Listings page, where you can correct the fields.');
  const input = ListingInputSchema.parse({ title, company, link: /^https?:\/\//i.test(page.url) ? page.url.slice(0, 600) : '', location: guess.location, arrangement: guess.arrangement, text: page.text.slice(0, MAX_LISTING_TEXT), origin: 'pasted', sourceFileName: '' });
  const stored = await store(deps, ownerId, { ...input, text: normaliseText(input.text) });
  return stored === 'duplicate' ? { listing: null, duplicate: true } : { listing: stored, duplicate: false };
}

/** RR-9: save a listing the user has checked. */
export async function addListing(deps: ListingDeps, ownerId: OwnerId, rawInput: ListingInput): Promise<Listing> {
  const input = ListingInputSchema.parse(rawInput);
  const stored = await store(deps, ownerId, { ...input, text: normaliseText(input.text) });
  if (stored === 'duplicate') throw new CoreError('duplicate_listing', 'You have already added that listing.');
  return stored;
}

function arrangementFrom(value: string, text: string): Arrangement | null {
  const named = ArrangementSchema.safeParse(value.trim().toLowerCase().replace(/[\s-]+/g, '_'));
  if (named.success) return named.data;
  if (/^(true|yes|1)$/i.test(value.trim())) return 'remote';
  return guessArrangement(`${value}\n${text}`);
}

/**
 * RR-9: import a batch file of many listings (CSV, JSON or JSON lines). Every
 * usable row becomes a listing; the rest are reported with the reason, and
 * rows already held are counted and left alone.
 */
export async function importListings(
  deps: ListingDeps,
  ownerId: OwnerId,
  file: { fileName: string; bytes: Uint8Array },
): Promise<ListingImport> {
  checkSize(file.bytes);
  const fileName = file.fileName.slice(-255);
  let rows;
  try {
    rows = parseBatch(fileName, decode(file.bytes));
  } catch (err) {
    throw new CoreError('invalid_listing', err instanceof Error ? err.message : 'That file could not be read.');
  }
  if (rows.length > MAX_BATCH_LISTINGS) {
    throw new CoreError('invalid_listing', `That file holds ${rows.length} listings. Import up to ${MAX_BATCH_LISTINGS} at a time.`);
  }
  const result: ListingImport = { added: [], duplicates: 0, skipped: [] };
  for (const { row, fields } of rows) {
    const text = normaliseText(fields.text).slice(0, MAX_LISTING_TEXT);
    const parsed = ListingInputSchema.safeParse({
      title: fields.title.replace(/\s+/g, ' ').slice(0, 160),
      company: fields.company.replace(/\s+/g, ' ').slice(0, 160),
      link: fields.link,
      location: fields.location.replace(/\s+/g, ' ').slice(0, 160),
      arrangement: arrangementFrom(fields.arrangement, text),
      text,
      origin: 'batch',
      sourceFileName: fileName,
    });
    if (!parsed.success) {
      const field = String(parsed.error.issues[0]?.path[0] ?? '');
      const reason =
        field === 'title' ? 'No job title.' : field === 'company' ? 'No company.' : field === 'link' ? 'The link is not a web address.' : 'Could not be read.';
      result.skipped.push({ row, reason });
      continue;
    }
    const stored = await store(deps, ownerId, parsed.data);
    if (stored === 'duplicate') result.duplicates += 1;
    else result.added.push(stored);
  }
  return result;
}

export function listListings(deps: Pick<ListingDeps, 'listings'>, ownerId: OwnerId): Promise<Listing[]> {
  return deps.listings.list(ownerId);
}

export async function deleteListing(deps: Pick<ListingDeps, 'listings'>, ownerId: OwnerId, id: string): Promise<void> {
  if (!(await deps.listings.get(ownerId, id))) throw new CoreError('not_found', 'That listing no longer exists.');
  await deps.listings.delete(ownerId, id);
}
