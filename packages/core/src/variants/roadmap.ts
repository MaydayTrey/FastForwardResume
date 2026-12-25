import { MAX_VERSION_NAME, RoadmapSchema } from '@ffr/records';
import type { Addition, AdditionField, Coverage, ResumeVersion, RoadmapExport, Lens, LensReading, ListingRequirements, ListingScore, Milestone, Roadmap, RoadmapStatus, RoadmapStep, Variant } from '@ffr/records';
import { benchmarkOf, fieldsOfPlan, requirementItemsOf, storedGapAnalysis } from '../analysis/gaps.ts';
import type { AnalysisDeps } from '../analysis/gaps.ts';
import { isGeneralTrait, isStandardCondition } from '../analysis/knockouts.ts';
import { hiringManagerTask, recruiterTask } from '../analysis/tasks.ts';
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
import { proposeVariantsTask } from './tasks.ts';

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
export function scoreListings(records: ListingRequirements[], coverage: Map<string, Coverage>, passMark: number): ListingScore {
  let listings = 0;
  let passes = 0;
  let shown = 0;
  for (const record of records) {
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
    if (weight === 0) continue;
    listings += 1;
    shown += got / weight;
    if (got / weight >= passMark) passes += 1;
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
  const [resume, target, analysis, planRecord, records] = await Promise.all([deps.resumes.latest(ownerId), deps.targets.get(ownerId), storedGapAnalysis(deps, ownerId), getInvestmentPlan(deps, ownerId), deps.requirements.list(ownerId)]);
  const current = analysis && resume && analysis.resumeId === resume.id && analysis.resumeConfirmedAt === resume.textConfirmedAt ? analysis : undefined;
  const fields = fieldsOfPlan(planRecord.plan);
  // Only what the plan's switches and hours allow today, whatever they were when the additions were proposed.
  const additions = (current?.additions?.items ?? []).filter((a) => fields.includes(a.field) && a.effortHours <= planRecord.totalHours);
  return { resume, target, analysis: current, planRecord, records, additions };
}

const sameBasis = (roadmap: Roadmap, b: Awaited<ReturnType<typeof basisOf>>) =>
  b.resume !== undefined &&
  b.analysis?.additions != null &&
  roadmap.basis.resumeId === b.resume.id &&
  roadmap.basis.resumeConfirmedAt === b.resume.textConfirmedAt &&
  roadmap.basis.additionsRanAt === b.analysis.additions.ranAt &&
  roadmap.basis.planSavedAt === b.planRecord.savedAt &&
  roadmap.passMark === PASS_MARK;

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
export function variantResumeText(resumeText: string, variant: Pick<Variant, 'additions'>): string {
  return placeLines(withoutContact(resumeText), variant.additions);
}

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
    const { output, reused } = await runModelTask(model, ownerId, proposeVariantsTask, {
      target: targetFields,
      additions: b.additions.map((a) => ({ id: a.id, field: a.field, name: a.name, what: a.what, effortHours: a.effortHours, covers: a.evidence.map((e) => e.name) })),
      budgetHours: totalHours,
      count: plan.variants,
    });
    const byId = new Map(b.additions.map((a) => [a.id, a]));
    const lines = new Map(output.lines.map((l) => [l.id, l.line.trim()]));
    const coverage = new Map(analysis.match!.matches.map((m) => [m.key, m.coverage]));
    const competition = analysis.competition;
    const passMark = PASS_MARK;
    const currentScore = scoreListings(b.records, coverage, passMark);
    // Readings are carried over only when the same variants came back, lines and all.
    const old = reused && before && sameBasis(before, b) && before.competition === competition ? new Map(before.variants.map((v) => [setKey(v.additions.map((a) => a.id)), v])) : new Map<string, Variant>();

    const seen = new Set<string>();
    const variants: Variant[] = [];
    const add = (name: string, rationale: string, ids: string[], ruled: boolean) => {
      // Only additions that were really proposed, each once.
      const items = [...new Set(ids)].map((id) => byId.get(id)).filter((a) => a !== undefined);
      const key = setKey(items.map((a) => a.id));
      // Within the hours, not empty, and not the same set as another variant.
      if (items.length === 0 || sum(items) > totalHours || seen.has(key) || variants.length >= plan.variants) return;
      seen.add(key);
      const after = new Map(coverage);
      for (const a of items) for (const e of a.evidence) after.set(e.key, 'exact');
      const score = scoreListings(b.records, after, passMark);
      variants.push({
        id: `v${variants.length + 1}`,
        name: name.trim() || `Variant ${variants.length + 1}`,
        rationale,
        byRule: ruled,
        additions: items.map((a) => ({ ...a, fitsBudget: true, line: lines.get(a.id) || a.name })),
        totalHours: sum(items),
        score,
        lift: score.passRate - currentScore.passRate,
        coverageLift: score.coverage - currentScore.coverage,
        readings: old.get(key)?.readings ?? [],
      });
    };
    for (const v of output.variants) add(v.name, v.rationale, v.additionIds, false);
    for (const v of byRule(b.additions, totalHours)) add(v.name, v.rationale, v.ids, true);

    const chosen = before?.chosenId && before.plan ? variants.find((v) => setKey(v.additions.map((a) => a.id)) === setKey(before.variants.find((o) => o.id === before.chosenId)?.additions.map((a) => a.id) ?? [])) : undefined;
    const roadmap: Roadmap = {
      title: b.target.title,
      basis: { resumeId: b.resume.id, resumeConfirmedAt: b.resume.textConfirmedAt, additionsRanAt: analysis.additions!.ranAt, planSavedAt: savedAt },
      competition,
      passMark,
      budgetHours: totalHours,
      hoursPerWeek: plan.hoursPerWeek,
      weeks,
      current: { score: currentScore, readings: analysis.readings.filter((r) => r.competition === competition) },
      variants: rank(variants),
      chosenId: chosen && old.size > 0 ? chosen.id : null,
      plan: chosen && old.size > 0 ? before!.plan : null,
      builtAt: reused && before && sameBasis(before, b) ? before.builtAt : at,
    };
    return { roadmap: await save(deps, ownerId, roadmap), reused };
  }

  if (!before || !sameBasis(before, b)) throw new CoreError('roadmap_not_ready', 'Build the variants first; your resume, additions or plan changed since the last ones were made.');
  const variant = before.variants.find((v) => v.id === input.variantId);
  if (!variant || !input.lens) throw new CoreError('not_found', 'That variant is not in the roadmap.');
  const lens = input.lens;
  const benchmark = await benchmarkOf(deps, ownerId);
  const { output, reused } = await runModelTask(model, ownerId, lens === 'recruiter' ? recruiterTask : hiringManagerTask, {
    target: targetFields,
    resumeText: variantResumeText(b.resume.extractedText, variant),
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

export async function exportRoadmap(deps: RoadmapDeps, ownerId: OwnerId, variantId: string): Promise<RoadmapExport> {
  const roadmap = await stored(deps, ownerId);
  if (!roadmap) throw new CoreError('roadmap_not_ready', 'Build the variants first.');
  return roadmapMarkdown(roadmap, variantId);
}
