import { MAX_EXTRACTION_BATCH } from '@ffr/records';
import type { ExtractionBatch, ExtractionStatus, Listing, ListingRequirements, Pattern, PatternReport, RequirementKind } from '@ffr/records';
import { CoreError } from '../errors.ts';
import { runModelTask } from '../model/runModelTask.ts';
import type { ModelDeps } from '../model/runModelTask.ts';
import type { OwnerId } from '../ports.ts';
import { extractRequirementsTask } from './extractRequirementsTask.ts';
import type { TargetRepository } from '../roles/ports.ts';
import type { ListingRepository, RequirementsRepository } from './ports.ts';
import { listingsInSearch } from './searches.ts';

export interface RequirementsDeps {
  listings: ListingRepository;
  requirements: RequirementsRepository;
  /** When given, only the current target role's listings are read and reported on. */
  targets?: TargetRepository;
}

/** A listing with less text than this has nothing to read (for example a title-only batch row). */
export const MIN_TEXT_TO_READ = 200;

// US dollars per million tokens, input then output. Used only to show an estimate before a run.
export const PRICES: Record<string, [number, number]> = {
  'claude-opus-5-6': [4, 20],
  'claude-opus-5-5': [4, 20],
  'claude-sonnet-5-6': [2, 10],
  'claude-haiku-5-5': [0.1, 0.5],
  'claude-fable-5-2': [8, 40],
};
const INSTRUCTION_TOKENS = 600;
const OUTPUT_TOKENS_PER_LISTING = 1500;
const CHARS_PER_TOKEN = 3.5;

async function pendingListings(deps: RequirementsDeps, ownerId: OwnerId) {
  const [listings, done] = await Promise.all([listingsInSearch(deps, ownerId), deps.requirements.list(ownerId)]);
  const read = new Set(done.map((r) => r.listingId));
  // Adzuna gives only the opening of a description and its terms do not allow more, so those are never read.
  const readable = listings.filter((l) => l.text.length >= MIN_TEXT_TO_READ && l.source !== 'adzuna');
  return { listings, done, readable, pending: readable.filter((l) => !read.has(l.id)) };
}

/** How many listings are still to be read and roughly what that will cost, shown before a run starts. */
export async function getExtractionStatus(deps: RequirementsDeps, model: Pick<ModelDeps, 'model'>, ownerId: OwnerId): Promise<ExtractionStatus> {
  const { listings, readable, pending } = await pendingListings(deps, ownerId);
  const inputTokens = Math.round(pending.reduce((sum, l) => sum + INSTRUCTION_TOKENS + l.text.length / CHARS_PER_TOKEN, 0));
  const outputTokens = pending.length * OUTPUT_TOKENS_PER_LISTING;
  const price = PRICES[model.model];
  return {
    listings: listings.length,
    extracted: readable.length - pending.length,
    pending: pending.length,
    tooShort: listings.length - readable.length,
    estimate: {
      model: model.model,
      inputTokens,
      outputTokens,
      usd: price ? Math.round(((inputTokens * price[0] + outputTokens * price[1]) / 1_000_000) * 100) / 100 : null,
    },
  };
}

// Failures that will repeat for every listing, so the run stops and the user is told.
const STOPS = new Set(['api_key_missing', 'api_key_rejected', 'notice_not_acknowledged', 'model_out_of_credit', 'model_rate_limited', 'model_unavailable']);

/**
 * RR-11: read the next few listings into their requirements. Each listing is
 * read once and the record stored. The interface calls this repeatedly, so
 * progress shows and stopping is always possible.
 */
export async function extractRequirements(
  deps: RequirementsDeps,
  model: ModelDeps,
  ownerId: OwnerId,
  input: { limit: number; skip: string[] },
): Promise<ExtractionBatch> {
  const skip = new Set(input.skip);
  const { pending } = await pendingListings(deps, ownerId);
  const queue = pending.filter((l) => !skip.has(l.id));
  const batch = queue.slice(0, Math.max(1, Math.min(MAX_EXTRACTION_BATCH, input.limit)));
  const failed: ExtractionBatch['failed'] = [];
  let done = 0;
  for (const listing of batch) {
    try {
      const { output } = await runModelTask(model, ownerId, extractRequirementsTask, { title: listing.title, text: listing.text });
      await deps.requirements.save(ownerId, { listingId: listing.id, ...output, extractedAt: model.clock().toISOString() });
      done += 1;
    } catch (err) {
      if (!(err instanceof CoreError) || STOPS.has(err.code)) throw err;
      failed.push({ listingId: listing.id, title: listing.title, reason: err.message.slice(0, 240) });
    }
  }
  return { done, failed, remaining: queue.length - batch.length };
}

export async function getListingRequirements(deps: RequirementsDeps, ownerId: OwnerId, listingId: string): Promise<ListingRequirements | undefined> {
  if (!(await deps.listings.get(ownerId, listingId))) throw new CoreError('not_found', 'That listing was not found.');
  return deps.requirements.get(ownerId, listingId);
}

// Different spellings of one requirement, so they count together.
const ALIASES: Record<string, string> = {
  'microsoft excel': 'excel', 'ms excel': 'excel', 'advanced excel': 'excel',
  'microsoft office': 'microsoft office', 'ms office': 'microsoft office', 'microsoft office suite': 'microsoft office',
  js: 'javascript', ts: 'typescript', postgres: 'postgresql', powerbi: 'power bi', 'microsoft power bi': 'power bi',
  'bachelors degree': "bachelor's degree", 'bachelor degree': "bachelor's degree", 'ba/bs': "bachelor's degree", 'bs/ba': "bachelor's degree",
  'undergraduate degree': "bachelor's degree", 'masters degree': "master's degree", 'master degree': "master's degree",
  'communication skills': 'communication', 'written and verbal communication': 'communication', 'verbal and written communication': 'communication',
  'problem solving skills': 'problem solving', 'problem-solving': 'problem solving', 'analytical skills': 'analytical thinking',
  'work authorisation': 'us work authorization', 'work authorization': 'us work authorization', 'authorized to work in the us': 'us work authorization',
  'no sponsorship': 'no visa sponsorship', 'no visa sponsorship available': 'no visa sponsorship',
};

/** The form two spellings of one requirement share. */
export function requirementKey(name: string): string {
  const tidy = name
    .toLowerCase()
    .replace(/[’`]/g, "'")
    .replace(/\s+/g, ' ')
    .replace(/^(strong|proficiency in|proficient in|experience with|knowledge of|familiarity with|working knowledge of)\s+/, '')
    .replace(/\s+(skills|proficiency|experience|knowledge)$/, (m) => (/^\s+experience$/.test(m) ? m : ''))
    .replace(/[.;:,]+$/, '')
    .trim();
  return ALIASES[tidy] ?? tidy;
}

const KIND_ORDER: RequirementKind[] = ['knockout', 'skill', 'education', 'experience', 'certification', 'project'];

/**
 * RR-12: the share of listings asking for each requirement, split by required
 * and preferred, out of the listings read. A listing counts once per
 * requirement, and as required if it says so anywhere.
 */
export function buildPatternReport(listings: Listing[], records: ListingRequirements[], title: string): PatternReport {
  const wanted = title.trim().toLowerCase();
  const matching = listings.filter((l) => wanted === '' || l.title.toLowerCase().includes(wanted));
  const ids = new Set(matching.map((l) => l.id));
  const sample = records.filter((r) => ids.has(r.listingId));
  const tally = new Map<string, { kind: RequirementKind; names: Map<string, number>; required: number; preferred: number }>();
  const years = new Map<number, number>();

  for (const record of sample) {
    if (record.minYearsExperience !== null) years.set(record.minYearsExperience, (years.get(record.minYearsExperience) ?? 0) + 1);
    const seen = new Map<string, { kind: RequirementKind; name: string; required: boolean }>();
    for (const r of record.requirements) {
      const key = `${r.kind}|${requirementKey(r.name)}`;
      const before = seen.get(key);
      seen.set(key, { kind: r.kind, name: before?.name ?? r.name, required: (before?.required ?? false) || r.importance === 'required' });
    }
    for (const [key, r] of seen) {
      const entry = tally.get(key) ?? { kind: r.kind, names: new Map<string, number>(), required: 0, preferred: 0 };
      entry.names.set(r.name, (entry.names.get(r.name) ?? 0) + 1);
      if (r.required) entry.required += 1;
      else entry.preferred += 1;
      tally.set(key, entry);
    }
  }

  const size = sample.length;
  const patterns: Pattern[] = [...tally.values()]
    .map((entry) => ({
      kind: entry.kind,
      // Shown under the spelling most listings used.
      name: [...entry.names].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))[0]![0],
      required: entry.required,
      preferred: entry.preferred,
      requiredShare: entry.required / size,
      preferredShare: entry.preferred / size,
    }))
    .sort(
      (a, b) =>
        b.required + b.preferred - (a.required + a.preferred) || b.required - a.required || KIND_ORDER.indexOf(a.kind) - KIND_ORDER.indexOf(b.kind) || a.name.localeCompare(b.name),
    )
    .slice(0, 400);

  return {
    title: title.trim(),
    sampleSize: size,
    listings: matching.length,
    patterns,
    experience: {
      stated: [...years.values()].reduce((a, b) => a + b, 0),
      byYears: [...years].map(([y, n]) => ({ years: y, listings: n })).sort((a, b) => a.years - b.years),
    },
  };
}

export async function getPatternReport(deps: RequirementsDeps, ownerId: OwnerId, title: string): Promise<PatternReport> {
  const [listings, all] = await Promise.all([listingsInSearch(deps, ownerId), deps.requirements.list(ownerId)]);
  const ids = new Set(listings.map((l) => l.id));
  return buildPatternReport(listings, all.filter((r) => ids.has(r.listingId)), title);
}
