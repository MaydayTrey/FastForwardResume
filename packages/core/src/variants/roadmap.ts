import { MAX_VERSION_NAME, RoadmapSchema } from '@ffr/records';
import type { GapAnalysis, Addition, AdditionField, ListingMatches, PlannedAddition, VariantPreview, Coverage, ResumeVersion, RoadmapExport, Lens, LensReading, ListingRequirements, ListingScore, Milestone, Roadmap, RoadmapStatus, RoadmapStep, Variant } from '@ffr/records';
import { benchmarkOf, fieldsOfPlan, requirementItemsOf, scopeOf, storedGapAnalysis } from '../analysis/gaps.ts';
import type { AnalysisDeps } from '../analysis/gaps.ts';
import { isGeneralTrait, isStandardCondition } from '../analysis/knockouts.ts';
import { hiringManagerTask, recruiterTask } from '../analysis/tasks.ts';
import { findWords, sentenceSpan } from '../analysis/sentence.ts';
import { CoreError } from '../errors.ts';
import { PRICES, requirementKey } from '../listings/requirements.ts';
import { runModelTask } from '../model/runModelTask.ts';
import type { ModelDeps } from '../model/runModelTask.ts';
import type { OwnerId } from '../ports.ts';
import { withoutContact } from '../resume/parserView.ts';
import { localDate } from '../tracker/dates.ts';
import { createVersionFromText } from '../tracker/versions.ts';
import type { VersionDeps } from '../tracker/versions.ts';
import { getInvestmentPlan } from './plan.ts';
import { finishLinesTask, proposeAlternativesTask, proposeVariantsTask } from './tasks.ts';
import { searchKey } from '../listings/searches.ts';

/**
 * M6 Variants (spec 4.3): the roadmap.
 *   RR-21: several distinct target resumes, each the current resume plus
 *          planned additions that fit the plan's hours and switches.
 *   RR-22: each scored against every listing read. The per-listing part is by
 *          rule and free (the owner's choice on 24 December 2026); the two
 *          readers of the gap analysis then read each variant.
 *   RR-23: the chosen variant laid out as milestones across the timeframe.
 * Kept in settings, one per owner. Nothing here alters the real resume.
 */

export type RoadmapDeps = AnalysisDeps;

const KEY = 'roadmap';
/** A run that is estimated to cost more than this is refused (spec, section 9). */
export const ROADMAP_CAP_USD = 5;
/**
 * A listing counts as a strong match when the resume shows at least this share
 * of what it asks for. One fixed mark, so the figure means the same at every
 * setting of the Gaps dial (the dial moves the readers' bar, not this count).
 * A working figure, not measured.
 */
export const PASS_MARK = 0.5;
const WORTH: Record<Coverage, number> = { exact: 1, near: 0.5, missing: 0 };

/** The 95% Wilson range for a share: wide when there are few listings. */
export function wilson(passes: number, n: number): { low: number; high: number } {
  if (n === 0) return { low: 0, high: 1 };
  const z = 1.96;
  const p = passes / n;
  const centre = p + (z * z) / (2 * n);
  const spread = z * Math.sqrt((p * (1 - p)) / n + (z * z) / (4 * n * n));
  const denom = 1 + (z * z) / n;
  return { low: Math.max(0, (centre - spread) / denom), high: Math.min(1, (centre + spread) / denom) };
}

/**
 * Scores a resume against each listing by rule. `coverage` says how well the
 * resume shows each requirement the match looked at; a requirement the match
 * did not look at cannot be judged and is left out. Required counts double;
 * general traits count half; standard conditions of employment are left out.
 */
/** The share of one listing's requirements a resume shows, or null when it asks for nothing the match covers. */
function shareOf(record: ListingRequirements, coverage: Map<string, Coverage>): number | null {
  {
    let weight = 0;
    let got = 0;
    const seen = new Set<string>();
    for (const r of record.requirements) {
      const key = `${r.kind}|${requirementKey(r.name)}`;
      const how = coverage.get(key);
      if (r.kind === 'knockout' || how === undefined || seen.has(key) || isStandardCondition(r.name)) continue;
      seen.add(key);
      const w = (r.importance === 'required' ? 2 : 1) * (isGeneralTrait(r.kind, r.name) ? 0.5 : 1);
      weight += w;
      got += w * WORTH[how];
    }
    return weight === 0 ? null : got / weight;
  }
}

export function scoreListings(records: ListingRequirements[], coverage: Map<string, Coverage>, passMark: number): ListingScore {
  let listings = 0;
  let passes = 0;
  let shown = 0;
  for (const record of records) {
    const share = shareOf(record, coverage);
    if (share === null) continue;
    listings += 1;
    shown += share;
    if (share >= passMark) passes += 1;
  }
  const range = wilson(passes, listings);
  return { listings, passes, passRate: listings ? passes / listings : 0, low: range.low, high: range.high, coverage: listings ? shown / listings : 0 };
}

const setKey = (ids: string[]) => [...ids].sort().join(',');
const sum = (items: { effortHours: number }[]) => items.reduce((n, a) => n + a.effortHours, 0);
const worth = (a: Addition) => a.evidence.reduce((n, e) => n + e.share, 0);

/** Combinations the app can put together itself, used only to make up the number the user asked for. */
function byRule(additions: Addition[], budget: number): { name: string; rationale: string; ids: string[] }[] {
  const fill = (order: Addition[], limit = budget) => {
    const ids: string[] = [];
    let hours = 0;
    for (const a of order) if (hours + a.effortHours <= limit) (ids.push(a.id), (hours += a.effortHours));
    return ids;
  };
  const perHour = [...additions].sort((a, b) => worth(b) / b.effortHours - worth(a) / a.effortHours);
  const quickest = [...additions].sort((a, b) => a.effortHours - b.effortHours);
  const biggest = [...additions].sort((a, b) => worth(b) - worth(a));
  return [
    { name: 'Most asked-for per hour', rationale: 'Takes the additions that answer the most listings for the hours they cost, until the hours run out.', ids: fill(perHour) },
    { name: 'Quick wins only', rationale: 'The shortest additions that fit in half your hours, leaving the rest of your time free.', ids: fill(quickest, budget / 2) },
    { name: 'The single biggest gap', rationale: 'Only the one addition that answers the most listings.', ids: biggest[0] ? [biggest[0].id] : [] },
    { name: 'As much as fits', rationale: 'Everything that fits in your hours, most asked-for first.', ids: fill(biggest) },
  ];
}

/** Best first: readers who would advance it, then listings passed, then requirements shown, then fewer hours. */
function rank(variants: Variant[]): Variant[] {
  const advances = (v: Variant) => v.readings.filter((r) => r.verdict === 'advance').length;
  return [...variants].sort((a, b) => advances(b) - advances(a) || b.score.passRate - a.score.passRate || b.score.coverage - a.score.coverage || a.totalHours - b.totalHours);
}

async function stored(deps: RoadmapDeps, ownerId: OwnerId): Promise<Roadmap | undefined> {
  const parsed = RoadmapSchema.safeParse(await deps.settings.get(ownerId, KEY));
  return parsed.success ? parsed.data : undefined;
}

/** Everything a roadmap is built from, read fresh. */
async function basisOf(deps: RoadmapDeps, ownerId: OwnerId) {
  const [resume, target, analysis, planRecord, scope] = await Promise.all([deps.resumes.latest(ownerId), deps.targets.get(ownerId), storedGapAnalysis(deps, ownerId), getInvestmentPlan(deps, ownerId), scopeOf(deps, ownerId)]);
  const { records, listings } = scope;
  // An analysis of other listings (all of them, or another single one) is not this roadmap's.
  const current = analysis && resume && analysis.resumeId === resume.id && analysis.resumeConfirmedAt === resume.textConfirmedAt && analysis.focusListingId === scope.focusId && (!target || searchKey(analysis.title) === searchKey(target.title)) ? analysis : undefined;
  const fields = fieldsOfPlan(planRecord.plan);
  // Only what the plan's switches and hours allow today, whatever they were when the additions were proposed.
  const additions = (current?.additions?.items ?? []).filter((a) => fields.includes(a.field) && a.effortHours <= planRecord.totalHours);
  return { resume, target, analysis: current, planRecord, records, listings, additions };
}

const sameBasis = (roadmap: Roadmap, b: Awaited<ReturnType<typeof basisOf>>) =>
  b.resume !== undefined &&
  b.analysis?.additions != null &&
  roadmap.basis.resumeId === b.resume.id &&
  roadmap.basis.resumeConfirmedAt === b.resume.textConfirmedAt &&
  roadmap.basis.additionsRanAt === b.analysis.additions.ranAt &&
  roadmap.basis.planSavedAt === b.planRecord.savedAt &&
  // A changed answer to an objection changes the resume every variant is read as.
  roadmap.basis.fixesAt === (b.analysis.objections?.choicesAt ?? null) &&
  roadmap.passMark === PASS_MARK;

interface ScoringContext {
  records: ListingRequirements[];
  coverage: Map<string, Coverage>;
  currentScore: ListingScore;
  passMark: number;
}

/** What scoring needs: the listings' requirements and how the resume fares on each today. */
function contextOf(b: Awaited<ReturnType<typeof basisOf>>): ScoringContext {
  const coverage = new Map((b.analysis?.match?.matches ?? []).map((m) => [m.key, m.coverage]));
  return { records: b.records, coverage, currentScore: scoreListings(b.records, coverage, PASS_MARK), passMark: PASS_MARK };
}

function scoreWith(ctx: ScoringContext, items: Pick<Addition, 'evidence'>[]): ListingScore {
  const after = new Map(ctx.coverage);
  for (const a of items) for (const e of a.evidence) after.set(e.key, 'exact');
  return scoreListings(ctx.records, after, ctx.passMark);
}

function makeVariant(ctx: ScoringContext, v: { id: string; name: string; rationale: string; byRule: boolean; custom: boolean; items: PlannedAddition[]; readings: LensReading[] }): Variant {
  const score = scoreWith(ctx, v.items);
  return { id: v.id, name: v.name, rationale: v.rationale, byRule: v.byRule, custom: v.custom, additions: v.items, totalHours: sum(v.items), score, lift: score.passRate - ctx.currentScore.passRate, coverageLift: score.coverage - ctx.currentScore.coverage, readings: v.readings };
}

const CHARS_PER_TOKEN = 3.5;

export async function getRoadmapStatus(deps: RoadmapDeps, model: Pick<ModelDeps, 'model'>, ownerId: OwnerId): Promise<RoadmapStatus> {
  const [b, roadmap] = await Promise.all([basisOf(deps, ownerId), stored(deps, ownerId)]);
  const wanted = b.planRecord.plan.variants;
  const price = PRICES[model.model];
  const resumeTokens = (b.resume?.extractedText.length ?? 0) / CHARS_PER_TOKEN;
  // One request to combine the additions, then two readers on each variant.
  const reads = wanted * 2;
  const input = 700 + JSON.stringify(b.additions).length / CHARS_PER_TOKEN + reads * (900 + 1200 + resumeTokens);
  const output = 2500 + reads * 900;
  return {
    roadmap: roadmap ?? null,
    stale: roadmap !== undefined && !sameBasis(roadmap, b),
    ready: { additions: b.additions.length, matchRun: b.analysis?.match != null, listingsRead: b.records.length, variantsWanted: wanted },
    estimate: { model: model.model, usd: price ? Math.round(((input * price[0] + output * price[1]) / 1_000_000) * 100) / 100 : null, capUsd: ROADMAP_CAP_USD, requests: 1 + reads },
  };
}

const SECTIONS: { fields: AdditionField[]; heading: RegExp; title: string }[] = [
  { fields: ['bachelors', 'masters'], heading: /^education\b/i, title: 'EDUCATION' },
  { fields: ['work_experience'], heading: /^((work|professional|relevant) )?experience\b|^employment\b/i, title: 'EXPERIENCE' },
  { fields: ['project'], heading: /^((personal|selected|academic|technical) )?projects?\b/i, title: 'PROJECTS' },
  { fields: ['certification'], heading: /^(licenses? (and|&) )?certifications?\b|^certificates?\b/i, title: 'CERTIFICATIONS' },
  { fields: ['skill'], heading: /^((technical|core|key|relevant) )?skills\b|^technologies\b/i, title: 'SKILLS' },
];
const ANY_HEADING = /^(education|((work|professional|relevant) )?experience|employment|((personal|selected|academic|technical) )?projects?|(licenses? (and|&) )?certifications?|certificates?|((technical|core|key|relevant) )?skills|technologies|summary|objective|profile|awards?|honou?rs|activities|leadership|volunteer|publications|interests|languages|coursework|references)\b/i;
const isHeading = (line: string, pattern: RegExp) => line.trim().length <= 40 && pattern.test(line.trim());

/**
 * The resume as a reader would see it once the variant's additions were done:
 * each planned line is placed in the section it belongs to (skills with the
 * skills, projects with the projects), and a section the resume lacks is
 * added under its usual heading. Contact details are replaced. Only for the
 * readers: the real resume is never changed.
 */
export function variantResumeText(resumeText: string, variant: { additions: { field: AdditionField; line: string; readAs?: string }[] }, fixes: Fix[] = []): string {
  // The readers are shown each planned line as it would read once done (readAs): a line with a blank left for a figure reads as an unfinished template.
  return placeLines(applyFixes(withoutContact(resumeText), fixes), variant.additions.map((a) => ({ field: a.field, line: a.readAs || a.line })));
}

/** An answer to a reader's objection, to be read into the resume: a rewording of the quoted words, or a line of evidence beside them. */
export interface Fix {
  kind: 'reword' | 'evidence';
  quote: string;
  text: string;
}

/**
 * The resume as it would read with the person's answers to the readers'
 * objections: a rewording replaces the words it is about, and a line of
 * evidence goes under the line it supports (or into the experience section
 * when that line cannot be found). Used only for the readers' speculative
 * reading; the real resume is never changed by it.
 */
export function applyFixes(resumeText: string, fixes: Fix[]): string {
  let text = resumeText;
  const loose: { field: AdditionField; line: string }[] = [];
  for (const fix of fixes) {
    const found = findWords(text, fix.quote);
    // The whole sentence or bullet the words sit in, however the lines wrap: a fix is never spliced into the middle of one.
    const whole = found ? sentenceSpan(text, found) : undefined;
    if (fix.kind === 'reword') {
      // A rewording with nothing to replace has nowhere to go.
      if (!whole) continue;
      text = text.slice(0, whole.start) + fix.text + text.slice(whole.end);
    } else if (whole) {
      // A line of evidence goes on its own line under the sentence it supports.
      const lineEnd = text.indexOf('\n', whole.end) < 0 ? text.length : text.indexOf('\n', whole.end);
      const rest = text.slice(whole.end, lineEnd).trim();
      text = `${text.slice(0, whole.end)}\n- ${fix.text}${rest ? `\n${rest}` : ''}${text.slice(lineEnd)}`;
    } else {
      loose.push({ field: 'work_experience', line: fix.text });
    }
  }
  return loose.length > 0 ? placeLines(text, loose) : text;
}

/** The answers the person gave to the objections of an analysis, ready to be read into the resume. */
export const fixesOf = (analysis: Pick<GapAnalysis, 'objections'> | undefined): Fix[] =>
  (analysis?.objections?.items ?? []).filter((o) => o.choice !== null && o.kind !== 'new_work').map((o) => ({ kind: o.kind as 'reword' | 'evidence', quote: o.quote, text: o.choice!.text }));

/** Places each line in the resume section its field belongs to; a section the resume lacks is added under its usual heading. */
export function placeLines(resumeText: string, additions: { field: AdditionField; line: string }[]): string {
  const variant = { additions };
  const lines = resumeText.split('\n');
  const missing: string[] = [];
  for (const section of SECTIONS) {
    const added = variant.additions.filter((a) => section.fields.includes(a.field)).map((a) => a.line);
    if (added.length === 0) continue;
    // Skills read as a list; everything else as bullets.
    const block = section.fields.includes('skill') ? [added.join(', ')] : added.map((l) => `- ${l}`);
    const start = lines.findIndex((l) => isHeading(l, section.heading));
    if (start < 0) {
      missing.push('', section.title, ...block);
      continue;
    }
    let end = lines.findIndex((l, i) => i > start && isHeading(l, ANY_HEADING));
    if (end < 0) end = lines.length;
    while (end > start + 1 && lines[end - 1]!.trim() === '') end -= 1;
    lines.splice(end, 0, ...block);
  }
  return [...lines, ...missing].join('\n');
}

/**
 * Runs one step and keeps the result.
 *   variants: one request combines the additions; code checks hours and
 *             distinctness, makes up the number by rule, and scores each
 *             against every listing.
 *   read:     one reader on one variant (two requests a variant in all).
 * Answers for the same inputs are reused, not paid for twice.
 */
export async function runRoadmapStep(deps: RoadmapDeps, model: ModelDeps, ownerId: OwnerId, input: { step: RoadmapStep; variantId?: string; lens?: Lens }): Promise<{ roadmap: Roadmap; reused: boolean }> {
  const b = await basisOf(deps, ownerId);
  if (!b.resume?.textConfirmedAt) throw new CoreError('text_not_confirmed', 'Upload your resume and confirm its text first, on the Resume page.');
  if (!b.target) throw new CoreError('target_missing', 'Set your target role first, on the Target role page.');
  if (!b.analysis?.match || !b.analysis.additions) throw new CoreError('roadmap_not_ready', 'Run the analysis on the Gaps page first: the roadmap is built from the additions it proposes.');
  if (b.additions.length === 0) throw new CoreError('roadmap_not_ready', 'None of the additions proposed on the Gaps page fit the switches and hours of your plan. Change the plan, or run the analysis again.');
  const analysis = b.analysis;
  const targetFields = { title: b.target.title, level: b.target.level, employmentType: b.target.employmentType };
  const at = deps.clock().toISOString();
  const before = await stored(deps, ownerId);

  if (input.step === 'variants') {
    const status = await getRoadmapStatus(deps, model, ownerId);
    if (status.estimate.usd !== null && status.estimate.usd > ROADMAP_CAP_USD) {
      throw new CoreError('over_cost_cap', `This run is estimated at $${status.estimate.usd.toFixed(2)}, more than the $${ROADMAP_CAP_USD} limit for one roadmap. Ask for fewer variants on the Plan page.`);
    }
    const { plan, totalHours, weeks, savedAt } = b.planRecord;
    // What the readers held against the resume that no fix of the person's answers: only an addition could.
    const objections = analysis.objections?.items ?? [];
    const standing = objections.filter((o) => o.choice === null).map((o) => o.point);
    const { output, reused } = await runModelTask(model, ownerId, proposeVariantsTask, {
      target: targetFields,
      additions: b.additions.map((a) => ({ id: a.id, field: a.field, name: a.name, what: a.what, effortHours: a.effortHours, covers: a.evidence.map((e) => e.name), answers: a.answers })),
      objections: standing,
      budgetHours: totalHours,
      count: plan.variants,
    });
    const lines = new Map(output.lines.map((l) => [l.id, l.line.trim()]));
    // How each line would read once the work is done, with illustrative figures: only where the real line leaves a blank.
    const readAs = new Map(output.lines.filter((l) => l.line.includes('[') && l.readAs.trim() !== '' && !l.readAs.includes('[')).map((l) => [l.id, l.readAs.trim()]));
    const competition = analysis.competition;
    const ctx = contextOf(b);
    const same = before !== undefined && sameBasis(before, b);
    // Alternatives the user asked for are kept while the additions they stand in for are still there.
    const proposed = new Set(b.additions.map((a) => a.id));
    const pool: PlannedAddition[] = [
      ...b.additions.map((a) => ({ ...a, fitsBudget: true, line: lines.get(a.id) || a.name, readAs: readAs.get(a.id) ?? '', alternativeTo: null })),
      ...(same ? before.pool.filter((a) => a.alternativeTo !== null && proposed.has(a.alternativeTo)) : []),
    ];
    const byId = new Map(pool.map((a) => [a.id, a]));
    // Readings are carried over only when the same variants came back, lines and all.
    const old = reused && same && before.competition === competition ? new Map(before.variants.map((v) => [setKey(v.additions.map((a) => a.id)), v])) : new Map<string, Variant>();

    const seen = new Set<string>();
    const variants: Variant[] = [];
    const add = (name: string, rationale: string, ids: string[], kind: 'model' | 'rule' | 'custom', id?: string) => {
      // Only additions that were really proposed, each once.
      const items = [...new Set(ids)].map((x) => byId.get(x)).filter((x) => x !== undefined);
      const key = setKey(items.map((x) => x.id));
      // Within the hours, not empty, and not the same set as another variant.
      if (items.length === 0 || sum(items) > totalHours || seen.has(key) || (kind !== 'custom' && variants.length >= plan.variants)) return;
      seen.add(key);
      variants.push(makeVariant(ctx, { id: id ?? `v${variants.length + 1}`, name: name.trim() || `Variant ${variants.length + 1}`, rationale, byRule: kind === 'rule', custom: kind === 'custom', items, readings: old.get(key)?.readings ?? [] }));
    };
    for (const v of output.variants) add(v.name, v.rationale, v.additionIds.filter((x) => proposed.has(x)), 'model');
    for (const v of byRule(b.additions, totalHours)) add(v.name, v.rationale, v.ids, 'rule');
    // The user's own variants survive a rebuild while what they are made of is still there.
    if (same) for (const v of before.variants.filter((x) => x.custom && x.additions.every((x2) => byId.has(x2.id)))) add(v.name, v.rationale, v.additions.map((x) => x.id), 'custom', v.id);
    const passMark = ctx.passMark;
    const currentScore = ctx.currentScore;

    const chosen = before?.chosenId && before.plan ? variants.find((v) => setKey(v.additions.map((a) => a.id)) === setKey(before.variants.find((o) => o.id === before.chosenId)?.additions.map((a) => a.id) ?? [])) : undefined;
    const roadmap: Roadmap = {
      title: b.target.title,
      basis: { resumeId: b.resume.id, resumeConfirmedAt: b.resume.textConfirmedAt, additionsRanAt: analysis.additions!.ranAt, planSavedAt: savedAt, fixesAt: analysis.objections?.choicesAt ?? null },
      fixes: objections.filter((o) => o.choice !== null).map((o) => ({ point: o.point, mode: o.choice!.mode, text: o.choice!.text })),
      standing,
      competition,
      passMark,
      budgetHours: totalHours,
      hoursPerWeek: plan.hoursPerWeek,
      weeks,
      current: { score: currentScore, readings: analysis.readings.filter((r) => r.competition === competition) },
      variants: rank(variants),
      pool,
      chosenId: chosen && old.size > 0 ? chosen.id : null,
      plan: chosen && old.size > 0 ? before!.plan : null,
      builtAt: reused && before && sameBasis(before, b) ? before.builtAt : at,
    };
    return { roadmap: await save(deps, ownerId, roadmap), reused };
  }

  if (!before || !sameBasis(before, b)) throw new CoreError('roadmap_not_ready', 'Build the variants first; your resume, additions or plan changed since the last ones were made.');
  const asked = before.variants.find((v) => v.id === input.variantId);
  if (!asked || !input.lens) throw new CoreError('not_found', 'That variant is not in the roadmap.');
  const lens = input.lens;
  // A planned piece of work whose line shows no figure reads to the readers as a list of duties. Its line is written once (one small request) before the first reading, and anything already read with the bare line is to be read again.
  const bare = asked.additions.filter(isBare);
  if (bare.length > 0) {
    const { output: done } = await runModelTask(model, ownerId, finishLinesTask, { target: targetFields, additions: bare.map((a) => ({ id: a.id, field: a.field, name: a.name, what: a.what, effortHours: a.effortHours })) });
    const better = new Map(done.lines.filter((l) => bare.some((a) => a.id === l.id) && finished(l.line, l.readAs) !== '').map((l) => [l.id, { line: l.line.trim(), readAs: finished(l.line, l.readAs) }]));
    const renew = <T extends PlannedAddition>(a: T): T => (better.has(a.id) ? { ...a, ...better.get(a.id)! } : a);
    before.pool = before.pool.map(renew);
    before.variants = before.variants.map((v) => (v.additions.some((a) => better.has(a.id)) ? { ...v, additions: v.additions.map(renew), readings: [] } : v));
  }
  const variant = before.variants.find((v) => v.id === input.variantId)!;
  const benchmark = await benchmarkOf(deps, ownerId);
  const { output, reused } = await runModelTask(model, ownerId, lens === 'recruiter' ? recruiterTask : hiringManagerTask, {
    target: targetFields,
    resumeText: variantResumeText(b.resume.extractedText, variant, fixesOf(analysis)),
    requirements: requirementItemsOf(benchmark),
    competition: before.competition,
  });
  const kept = reused ? variant.readings.find((r) => r.lens === lens)?.readAt : undefined;
  const reading: LensReading = { ...output, lens, readAt: kept ?? at, competition: before.competition };
  const readings = [...variant.readings.filter((r) => r.lens !== lens), reading].sort((x, y) => (x.lens === 'recruiter' ? -1 : 1) - (y.lens === 'recruiter' ? -1 : 1));
  const variants = rank(before.variants.map((v) => (v.id === variant.id ? { ...v, readings } : v)));
  return { roadmap: await save(deps, ownerId, { ...before, variants }), reused };
}

async function save(deps: RoadmapDeps, ownerId: OwnerId, roadmap: Roadmap): Promise<Roadmap> {
  const saved = RoadmapSchema.parse(roadmap);
  await deps.settings.set(ownerId, KEY, saved, deps.clock());
  return saved;
}

const addDays = (date: string, days: number) => {
  const d = new Date(`${date}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
};

/**
 * Lays a variant's additions out one after another at the plan's hours a week.
 * An addition whose "needs first" names another addition comes after it;
 * otherwise the order is the one they were proposed in, most worthwhile first.
 */
export function layOut(variant: Pick<Variant, 'additions'>, hoursPerWeek: number, startDate: string): Milestone[] {
  const left = [...variant.additions];
  const order: typeof left = [];
  const mentions = (a: (typeof left)[number], other: (typeof left)[number]) => a.prerequisites.some((p) => p.toLowerCase().includes(other.name.toLowerCase()));
  while (left.length > 0) {
    // The first one that waits on nothing still to come; if they wait on each other, the first as proposed.
    const next = left.find((a) => !left.some((o) => o !== a && mentions(a, o))) ?? left[0]!;
    order.push(next);
    left.splice(left.indexOf(next), 1);
  }
  let hours = 0;
  return order.map((a) => {
    const startWeek = Math.floor(hours / hoursPerWeek) + 1;
    hours += a.effortHours;
    const endWeek = Math.max(startWeek, Math.ceil(hours / hoursPerWeek));
    return { additionId: a.id, name: a.name, field: a.field, what: a.what, line: a.line, hours: a.effortHours, startWeek, endWeek, startDate: addDays(startDate, (startWeek - 1) * 7), endDate: addDays(startDate, endWeek * 7 - 1), prerequisites: a.prerequisites, completedAt: null, resumeLine: '', versionId: null };
  });
}

/** RR-23: the chosen variant becomes milestones across the timeframe, starting today. Null clears the choice. */
export async function chooseVariant(deps: RoadmapDeps, ownerId: OwnerId, variantId: string | null): Promise<Roadmap> {
  const roadmap = await stored(deps, ownerId);
  if (!roadmap) throw new CoreError('roadmap_not_ready', 'Build the variants first.');
  if (variantId === null) return save(deps, ownerId, { ...roadmap, chosenId: null, plan: null });
  const variant = roadmap.variants.find((v) => v.id === variantId);
  if (!variant) throw new CoreError('not_found', 'That variant is not in the roadmap.');
  const now = deps.clock();
  const startDate = localDate(now);
  // Choosing again keeps what was already recorded as done.
  const done = new Map((roadmap.plan?.milestones ?? []).filter((m) => m.completedAt).map((m) => [m.additionId, m]));
  const milestones = layOut(variant, roadmap.hoursPerWeek, startDate).map((m) => {
    const was = done.get(m.additionId);
    return was ? { ...m, completedAt: was.completedAt, resumeLine: was.resumeLine, versionId: was.versionId } : m;
  });
  const weeks = milestones.at(-1)!.endWeek;
  return save(deps, ownerId, { ...roadmap, chosenId: variant.id, plan: { startDate, endDate: milestones.at(-1)!.endDate, weeks, fitsTimeframe: weeks <= roadmap.weeks, milestones, chosenAt: now.toISOString() } });
}

/**
 * RR-24: a milestone recorded as done. Its line, as the user now words it,
 * goes into a new resume version in the section it belongs to; later
 * milestones build on that version. The uploaded resume itself is not changed.
 */
export async function completeMilestone(deps: RoadmapDeps & Pick<VersionDeps, 'versions' | 'newId'>, ownerId: OwnerId, input: { additionId: string; line: string }): Promise<{ roadmap: Roadmap; version: ResumeVersion }> {
  const roadmap = await stored(deps, ownerId);
  if (!roadmap?.plan) throw new CoreError('roadmap_not_ready', 'Choose a variant first; its milestones are what you record as done.');
  const milestone = roadmap.plan.milestones.find((m) => m.additionId === input.additionId);
  if (!milestone) throw new CoreError('not_found', 'That milestone is not in your plan.');
  if (milestone.completedAt) throw new CoreError('roadmap_not_ready', 'That milestone is already recorded as done. Edit its line on the Versions page.');
  const line = input.line.trim().replace(/\s+/g, ' ');
  if (line.length < 2 || line.length > 240) throw new CoreError('no_text_found', 'Write the line as it should appear on your resume, in up to 240 characters.');
  const resume = await deps.resumes.get(ownerId, roadmap.basis.resumeId);
  if (!resume) throw new CoreError('not_found', 'The resume this roadmap was built from no longer exists.');
  // Build on the version the last recorded milestone made, so the lines add up.
  const last = roadmap.plan.milestones.filter((m) => m.versionId && m.completedAt).sort((a, b) => b.completedAt!.localeCompare(a.completedAt!))[0];
  const base = (last && (await deps.versions.get(ownerId, last.versionId!))?.text) || resume.extractedText;
  const version = await createVersionFromText(deps, ownerId, {
    resumeId: resume.id,
    name: `After: ${milestone.name}`.slice(0, MAX_VERSION_NAME),
    milestone: milestone.name,
    text: placeLines(base, [{ field: milestone.field, line }]),
    numberIfTaken: true,
  });
  const at = deps.clock().toISOString();
  const milestones = roadmap.plan.milestones.map((m) => (m.additionId === milestone.additionId ? { ...m, completedAt: at, resumeLine: line, versionId: version.id } : m));
  return { roadmap: await save(deps, ownerId, { ...roadmap, plan: { ...roadmap.plan, milestones } }), version };
}

const FIELD_NAMES: Record<AdditionField, string> = { skill: 'Skill', certification: 'Certification', bachelors: "Bachelor's degree", masters: "Master's degree", project: 'Project', work_experience: 'Work experience' };
const percent = (share: number) => `${Math.round(share * 100)}%`;

/** RR-25: one variant, and its plan if it is the chosen one, as Markdown. Every line not yet done is marked planned. */
export function roadmapMarkdown(roadmap: Roadmap, variantId: string): RoadmapExport {
  const variant = roadmap.variants.find((v) => v.id === variantId);
  if (!variant) throw new CoreError('not_found', 'That variant is not in the roadmap.');
  const plan = roadmap.chosenId === variant.id ? roadmap.plan : null;
  const done = new Map((plan?.milestones ?? []).filter((m) => m.completedAt).map((m) => [m.additionId, m]));
  const verdict = (readings: Variant['readings']) => (readings.length ? readings.map((r) => `${r.lens === 'recruiter' ? 'recruiter' : 'hiring manager'}: ${r.verdict}`).join(', ') : 'not read');
  const out = [
    `# ${variant.name}`,
    '',
    `A target resume for **${roadmap.title}**. This is a plan, not a record: every line marked (planned) has not been done yet.`,
    '',
    variant.rationale,
    '',
    `- Hours: ${variant.totalHours} of ${roadmap.budgetHours} available`,
    `- Shows ${percent(variant.score.coverage)} of what the listings ask for (today: ${percent(roadmap.current.score.coverage)}), a strong match on ${variant.score.passes} of ${variant.score.listings} listings (today: ${roadmap.current.score.passes})`,
    `- Readers, as a model of a recruiter and a hiring manager: ${verdict(variant.readings)} (today: ${verdict(roadmap.current.readings)})`,
    '',
    '## Lines this adds to the resume',
    '',
    ...variant.additions.map((a) => `- ${done.get(a.id)?.resumeLine || a.line} ${done.has(a.id) ? '(done)' : '(planned)'} · ${FIELD_NAMES[a.field]}, ${a.effortHours} hours`),
  ];
  if (plan) {
    out.push('', '## Plan', '', `${plan.weeks} weeks at ${roadmap.hoursPerWeek} hours a week, ${plan.startDate} to ${plan.endDate}.`, '');
    plan.milestones.forEach((m, i) => {
      out.push(`${i + 1}. **${m.name}** ${m.completedAt ? '(done)' : '(planned)'} · weeks ${m.startWeek} to ${m.endWeek}, ${m.startDate} to ${m.endDate}, ${m.hours} hours`, `   ${m.what}`);
      if (m.prerequisites.length > 0) out.push(`   Needs first: ${m.prerequisites.join('; ')}`);
    });
  }
  out.push('', '---', 'Scores are estimates made by rule and by a model from the listings collected; they are not predictions of an employer\'s decision.');
  const slug = variant.name.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 60) || 'variant';
  return { fileName: `${plan ? 'plan' : 'variant'}-${slug}.md`, markdown: out.join('\n') };
}

/** How many variants go to an outside reviewer: enough to compare, few enough to read. */
export const MENTOR_VARIANTS = 3;

/**
 * RR-34: the top variants written out for a mentor or recruiter to comment on.
 * Made on this computer. Everything in it is labelled hypothetical; it holds
 * the lines each variant would add, never the resume or any contact detail,
 * and an illustrative figure is never shown as a result.
 */
export function mentorMarkdown(roadmap: Roadmap, today: string): RoadmapExport {
  // Best first, as the roadmap keeps them; the chosen one is always among them.
  const chosen = roadmap.variants.find((v) => v.id === roadmap.chosenId);
  const top = roadmap.variants.slice(0, MENTOR_VARIANTS);
  if (chosen && !top.includes(chosen)) top.splice(MENTOR_VARIANTS - 1, 1, chosen);
  if (top.length === 0) throw new CoreError('roadmap_not_ready', 'Build the variants first.');
  const said = (v: { readings: Variant['readings'] }) => (v.readings.length ? v.readings.map((r) => `${r.lens === 'recruiter' ? 'recruiter' : 'hiring manager'} ${r.verdict === 'advance' ? 'would advance' : 'would reject'}`).join(', ') : 'not read');
  const out = [
    `# Feedback request: ways to strengthen a resume for ${roadmap.title}`,
    '',
    `**Hypothetical.** Nothing below has been done yet. These are ${top.length === 1 ? 'one option' : `${top.length} options`} for what to add to a resume over the coming months, drawn up on ${today} from job listings for this role. Every line is a plan, and a gap written as [number] is a result that does not exist yet. Please do not treat any of it as a record of experience.`,
    '',
    `Time available: ${roadmap.budgetHours} hours (${roadmap.hoursPerWeek} a week for ${roadmap.weeks} weeks).`,
    `The resume as it stands shows ${percent(roadmap.current.score.coverage)} of what the listings ask for.`,
    '',
    '## What I would like your view on',
    '',
    '1. Which option would you choose, and why?',
    '2. Is anything here not worth the hours, or unrealistic in the time?',
    '3. What is missing that you would expect to see for this role?',
    '4. Would the planned lines, once true, read as credible to you?',
  ];
  top.forEach((v, i) => {
    out.push('', `## Option ${i + 1}: ${v.name}${v.id === roadmap.chosenId ? ' (the one I am leaning towards)' : ''} (hypothetical)`, '', v.rationale, '', `- Hours: ${v.totalHours}`, `- Estimate: would show ${percent(v.score.coverage)} of what the listings ask for`, `- A model of two readers, not real people: ${said(v)}`, '', 'Planned additions:', '');
    // A milestone recorded complete is the one thing here that is not hypothetical, and is said so.
    const done = new Set(v.id === roadmap.chosenId ? (roadmap.plan?.milestones ?? []).filter((m) => m.completedAt).map((m) => m.additionId) : []);
    for (const a of v.additions) out.push(`- **${a.name}** (${FIELD_NAMES[a.field]}, ${a.effortHours} hours, ${done.has(a.id) ? 'already done' : 'planned'})`, `  ${done.has(a.id) ? 'Adds' : 'Would add'} the line: ${a.line}`);
    const against = v.readings.flatMap((r) => r.reasons.filter((x) => x.weighs === 'against').map((x) => x.point));
    const unique = [...new Set(against)].slice(0, 4);
    if (unique.length > 0) out.push('', 'Doubts the modelled readers still had:', '', ...unique.map((p) => `- ${p}`));
  });
  out.push('', '---', 'Hypothetical plans for outside review. The estimates are made by rule and by a model from the listings collected; they are not predictions of an employer\'s decision.');
  return { fileName: `feedback-request-${today}.md`, markdown: out.join('\n') };
}

export async function exportForMentor(deps: RoadmapDeps, ownerId: OwnerId): Promise<RoadmapExport> {
  const roadmap = await stored(deps, ownerId);
  if (!roadmap) throw new CoreError('roadmap_not_ready', 'Build the variants first.');
  return mentorMarkdown(roadmap, deps.clock().toISOString().slice(0, 10));
}

export async function exportRoadmap(deps: RoadmapDeps, ownerId: OwnerId, variantId: string): Promise<RoadmapExport> {
  const roadmap = await stored(deps, ownerId);
  if (!roadmap) throw new CoreError('roadmap_not_ready', 'Build the variants first.');
  return roadmapMarkdown(roadmap, variantId);
}

// ---- The builder: the user's own combinations, and alternatives to an addition -----------

async function current(deps: RoadmapDeps, ownerId: OwnerId) {
  const [b, roadmap] = await Promise.all([basisOf(deps, ownerId), stored(deps, ownerId)]);
  if (!roadmap || !sameBasis(roadmap, b)) throw new CoreError('roadmap_not_ready', 'Build the roadmap first; your resume, additions or plan changed since the last one was made.');
  if (roadmap.pool.length === 0) throw new CoreError('roadmap_not_ready', 'Build the roadmap again to use the builder; this one was made before it existed. Nothing is charged for answers already stored.');
  return { b, roadmap };
}

const pick = (roadmap: Roadmap, ids: string[]) => {
  const byId = new Map(roadmap.pool.map((a) => [a.id, a]));
  return [...new Set(ids)].map((id) => byId.get(id)).filter((a) => a !== undefined);
};

/** What a combination would score, by rule and at no cost, before the user decides to keep it. */
export async function previewVariant(deps: RoadmapDeps, ownerId: OwnerId, additionIds: string[]): Promise<VariantPreview> {
  const { b, roadmap } = await current(deps, ownerId);
  const ctx = contextOf(b);
  const items = pick(roadmap, additionIds);
  const score = scoreWith(ctx, items);
  // The checklist: every requirement that counts toward the score, and where it stands with these ticked.
  const asked = new Map<string, number>();
  for (const record of b.records) {
    const seen = new Set<string>();
    for (const r of record.requirements) {
      const key = `${r.kind}|${requirementKey(r.name)}`;
      if (r.kind === 'knockout' || seen.has(key) || isStandardCondition(r.name)) continue;
      seen.add(key);
      asked.set(key, (asked.get(key) ?? 0) + 1);
    }
  }
  const answers = (list: PlannedAddition[], key: string) => list.filter((a) => a.evidence.some((e) => e.key === key)).map((a) => a.id);
  const rank = { missing: 0, covered: 1, near: 2, have: 3 } as const;
  const requirements = (b.analysis?.match?.matches ?? [])
    .filter((m) => asked.has(m.key))
    .map((m) => {
      const by = answers(items, m.key);
      const state = m.coverage === 'exact' ? ('have' as const) : by.length > 0 ? ('covered' as const) : m.coverage === 'near' ? ('near' as const) : ('missing' as const);
      return { key: m.key, name: m.name, listings: asked.get(m.key)!, state, by, canCover: answers(roadmap.pool, m.key) };
    })
    .sort((x, y) => rank[x.state] - rank[y.state] || y.listings - x.listings || x.name.localeCompare(y.name));
  return { totalHours: sum(items), fitsBudget: sum(items) <= roadmap.budgetHours, score, lift: score.passRate - ctx.currentScore.passRate, coverageLift: score.coverage - ctx.currentScore.coverage, requirements };
}

/** Keeps a combination the user chose as a variant of its own, scored like the others. The readers have not read it until asked. */
export async function saveCustomVariant(deps: RoadmapDeps, ownerId: OwnerId, input: { name: string; additionIds: string[] }): Promise<Roadmap> {
  const { b, roadmap } = await current(deps, ownerId);
  const items = pick(roadmap, input.additionIds);
  if (items.length === 0) throw new CoreError('roadmap_not_ready', 'Tick at least one addition.');
  if (sum(items) > roadmap.budgetHours) throw new CoreError('invalid_settings', `That comes to ${sum(items)} hours, more than the ${roadmap.budgetHours} your plan allows. Untick something, or raise your hours on the Plan page.`);
  const key = setKey(items.map((a) => a.id));
  const twin = roadmap.variants.find((v) => setKey(v.additions.map((a) => a.id)) === key);
  if (twin) throw new CoreError('duplicate_name', `That is the same combination as “${twin.name}”.`);
  if (roadmap.variants.length >= 30) throw new CoreError('invalid_settings', 'Remove one of your own variants first; the roadmap holds at most 30.');
  const used = new Set(roadmap.variants.map((v) => v.id));
  let n = 1;
  while (used.has(`c${n}`)) n += 1;
  const name = input.name.trim().replace(/\s+/g, ' ').slice(0, 80) || `My variant ${n}`;
  const variant = makeVariant(contextOf(b), { id: `c${n}`, name, rationale: 'Put together by you in the builder.', byRule: false, custom: true, items, readings: [] });
  return save(deps, ownerId, { ...roadmap, variants: rank([...roadmap.variants, variant]) });
}

export async function removeCustomVariant(deps: RoadmapDeps, ownerId: OwnerId, variantId: string): Promise<Roadmap> {
  const roadmap = await stored(deps, ownerId);
  const variant = roadmap?.variants.find((v) => v.id === variantId);
  if (!roadmap || !variant) throw new CoreError('not_found', 'That variant is not in the roadmap.');
  if (!variant.custom) throw new CoreError('invalid_settings', 'Only a variant you built yourself can be removed.');
  const chosen = roadmap.chosenId === variantId;
  return save(deps, ownerId, { ...roadmap, variants: roadmap.variants.filter((v) => v.id !== variantId), chosenId: chosen ? null : roadmap.chosenId, plan: chosen ? null : roadmap.plan });
}

/** A planned project or job whose line has no figure, no blank and nothing finished to show the readers. */
const isBare = (a: PlannedAddition) => (a.field === 'project' || a.field === 'work_experience') && a.readAs === '' && !/\d|\[/.test(a.line);

/** How a line with blanks would read finished: kept only where the real line has a blank and the finished one has none. */
const finished = (line: string, readAs: string) => (line.includes('[') && readAs.trim() !== '' && !readAs.includes('[') ? readAs.trim() : '');

/**
 * Other ways to answer what one addition answers (one request). Code keeps
 * only fields the plan allows, things that fit the hours, names not already
 * listed, and requirements the original really answers.
 */
export async function proposeAlternatives(deps: RoadmapDeps, model: ModelDeps, ownerId: OwnerId, additionId: string): Promise<{ roadmap: Roadmap; added: number; rewritten: number; reused: boolean }> {
  const { b, roadmap } = await current(deps, ownerId);
  const original = roadmap.pool.find((a) => a.id === additionId);
  if (!original || !b.target) throw new CoreError('not_found', 'That addition is not in the roadmap.');
  // Alternatives to an alternative are filed under the first one, so the list stays flat.
  const root = original.alternativeTo ?? original.id;
  const fields = fieldsOfPlan(b.planRecord.plan);
  if (original.evidence.length === 0) throw new CoreError('roadmap_not_ready', 'This addition answers a reader\'s objection rather than something the listings ask for, so there is no requirement to find other ways of meeting.');
  const covers = original.evidence.map((e, i) => ({ id: `c${i + 1}`, name: e.name }));
  // Alternatives made before lines were written as work done and counted: a project or job line with no figure and no blank.
  const weak = roadmap.pool.filter((a) => a.alternativeTo === root && isBare(a)).slice(0, 8);
  const { output, reused } = await runModelTask(model, ownerId, proposeAlternativesTask, {
    target: { title: b.target.title, level: b.target.level, employmentType: b.target.employmentType },
    addition: { field: original.field, name: original.name, what: original.what, effortHours: original.effortHours },
    covers,
    fields,
    existing: roadmap.pool.filter((a) => a.id !== original.id).map((a) => a.name),
    budgetHours: roadmap.budgetHours,
    rewrite: weak.map((a) => ({ id: a.id, name: a.name, what: a.what })),
  });
  // Lines written again for alternatives already held; a variant that uses one must be read again.
  const better = new Map(output.rewritten.filter((r) => weak.some((a) => a.id === r.id) && r.line.trim() !== '').map((r) => [r.id, { line: r.line.trim(), readAs: finished(r.line, r.readAs) }]));
  const renew = <T extends PlannedAddition>(a: T): T => (better.has(a.id) ? { ...a, ...better.get(a.id)! } : a);
  if (better.size > 0) {
    roadmap.pool = roadmap.pool.map(renew);
    roadmap.variants = roadmap.variants.map((v) => (v.additions.some((a) => better.has(a.id)) ? { ...v, additions: v.additions.map(renew), readings: [] } : v));
  }
  const evidence = new Map(covers.map((c, i) => [c.id, original.evidence[i]!]));
  const names = new Set(roadmap.pool.map((a) => a.name.toLowerCase()));
  const ids = new Set(roadmap.pool.map((a) => a.id));
  const added: PlannedAddition[] = [];
  for (const alt of output.alternatives) {
    const answers = [...new Set(alt.covers)].map((id) => evidence.get(id)).filter((e) => e !== undefined);
    const name = alt.name.trim();
    if (!fields.includes(alt.field) || answers.length === 0 || alt.effortHours > roadmap.budgetHours || names.has(name.toLowerCase()) || roadmap.pool.length + added.length >= 80) continue;
    let n = 1;
    while (ids.has(`${root}x${n}`)) n += 1;
    const id = `${root}x${n}`;
    ids.add(id);
    names.add(name.toLowerCase());
    added.push({ id, field: alt.field, name, what: alt.what, effortHours: alt.effortHours, prerequisites: alt.prerequisites.filter((p) => p.trim() !== ''), answers: original.answers, evidence: answers, fitsBudget: true, readAs: finished(alt.line, alt.readAs), line: alt.line.trim() || name, alternativeTo: root });
  }
  return { roadmap: added.length > 0 || better.size > 0 ? await save(deps, ownerId, { ...roadmap, pool: [...roadmap.pool, ...added] }) : roadmap, added: added.length, rewritten: better.size, reused };
}

/**
 * The listings behind a score: how much of each one the resume shows today
 * and with these additions done. By rule, at no cost. Best after first.
 */
export async function listingMatches(deps: RoadmapDeps, ownerId: OwnerId, additionIds: string[]): Promise<ListingMatches> {
  const [b, roadmap] = await Promise.all([basisOf(deps, ownerId), stored(deps, ownerId)]);
  if (!roadmap || !sameBasis(roadmap, b)) throw new CoreError('roadmap_not_ready', 'Build the roadmap first; your resume, additions or plan changed since the last one was made.');
  const ctx = contextOf(b);
  const known = new Map([...roadmap.variants.flatMap((v) => v.additions), ...roadmap.pool].map((a) => [a.id, a]));
  const after = new Map(ctx.coverage);
  for (const id of new Set(additionIds)) for (const e of known.get(id)?.evidence ?? []) after.set(e.key, 'exact');
  const byId = new Map(b.listings.map((l) => [l.id, l]));
  const listings = b.records.flatMap((record) => {
    const before = shareOf(record, ctx.coverage);
    const listing = byId.get(record.listingId);
    if (before === null || !listing) return [];
    return [{ listingId: listing.id, title: listing.title.slice(0, 200), company: listing.company.slice(0, 200), before, after: shareOf(record, after) ?? before }];
  });
  return { passMark: ctx.passMark, listings: listings.sort((x, y) => y.after - x.after || y.before - x.before) };
}
