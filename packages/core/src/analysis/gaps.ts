import { GapAnalysisSchema } from '@ffr/records';
import type { FixMode, Objection } from '@ffr/records';
import { sortObjectionsTask } from './objectionsTask.ts';
import { wholeSentence } from './sentence.ts';
import type { Focus, Addition, AdditionField, AnalysisStep, Competition, GapAnalysis, GapAnalysisStatus, InvestmentPlan, KnockoutCheck, Lens, Pattern, RequirementMatch, Resume, RivalArea, Target } from '@ffr/records';
import { CoreError } from '../errors.ts';
import { listingsInSearch, searchKey } from '../listings/searches.ts';
import { baselineLines, companyBaseline, currentHiredBaseline } from './hiredBaseline.ts';
import type { ListingRepository, RequirementsRepository } from '../listings/ports.ts';
import { buildPatternReport, PRICES, requirementKey } from '../listings/requirements.ts';
import { runModelTask } from '../model/runModelTask.ts';
import type { ModelDeps } from '../model/runModelTask.ts';
import type { Clock, OwnerId, SettingsRepository } from '../ports.ts';
import { withoutContact } from '../resume/parserView.ts';
import type { ProfileRepository, ResumeRepository } from '../resume/ports.ts';
import type { TargetRepository } from '../roles/ports.ts';
import { getInvestmentPlan } from '../variants/plan.ts';
import { getApplicantDetails } from '../apply/kit.ts';
import { isGeneralTrait, isStandardCondition, presentAnalysis } from './knockouts.ts';
import { consensusTask, hiredRivalTask, hiringManagerTask, matchBenchmarkTask, proposeAdditionsTask, recruiterTask, rivalTask } from './tasks.ts';
import type { RivalOutput } from './tasks.ts';
import type { BenchmarkItem } from './tasks.ts';

/**
 * M5 Analysis (spec 4.1). The benchmark is what the listings read so far ask
 * for (the pattern report). The resume is read against it through lenses,
 * each a model of one kind of reader and labelled as such:
 *   keyword and knockout match (RR-15), recruiter skim and hiring manager (RR-16).
 * From what is missing, additions worth considering are proposed (RR-20).
 * The latest analysis is kept, one per owner; each step is one model call.
 */

export interface AnalysisDeps {
  resumes: ResumeRepository;
  profiles: ProfileRepository;
  targets: TargetRepository;
  listings: ListingRepository;
  requirements: RequirementsRepository;
  settings: SettingsRepository;
  clock: Clock;
}

const KEY = 'gapAnalysis';
const RIVAL_AREAS: RivalArea[] = ['skills', 'experience', 'projects', 'education', 'results'];
/** How much of the benchmark is checked: the requirements most listings ask for. */
export const MAX_BENCHMARK_REQUIREMENTS = 40;
export const MAX_BENCHMARK_KNOCKOUTS = 15;

export interface Benchmark {
  sampleSize: number;
  requirements: (Pattern & { key: string })[];
  knockouts: (Pattern & { key: string })[];
}

/** The requirements asked for most across the listings read. With a fair sample, ones a single listing asks for are left out. */
export function buildBenchmark(report: { sampleSize: number; patterns: Pattern[] }): Benchmark {
  const keyed = report.patterns.map((p) => ({ ...p, key: `${p.kind}|${requirementKey(p.name)}` }));
  const floor = report.sampleSize >= 5 ? 2 : 1;
  const asked = (p: Pattern) => p.required + p.preferred;
  return {
    sampleSize: report.sampleSize,
    requirements: keyed.filter((p) => p.kind !== 'knockout' && asked(p) >= floor).slice(0, MAX_BENCHMARK_REQUIREMENTS),
    knockouts: keyed.filter((p) => p.kind === 'knockout' && asked(p) >= floor).slice(0, MAX_BENCHMARK_KNOCKOUTS),
  };
}

const item = (prefix: string, sampleSize: number) => (p: Pattern, index: number): BenchmarkItem => ({
  id: `${prefix}${index + 1}`,
  kind: p.kind,
  name: p.name,
  percent: Math.round(((p.required + p.preferred) / Math.max(1, sampleSize)) * 100),
});

/** The benchmark's requirements as the readers are sent them. */
export const requirementItemsOf = (benchmark: Benchmark): BenchmarkItem[] => benchmark.requirements.map(item('r', benchmark.sampleSize));

const FOCUS_KEY = 'focusListing';

/**
 * The listings the analysis and the roadmap are run against: every listing
 * read, or the one the user pointed them at. A focus on a listing that has
 * since been removed, or was never read, counts as no focus.
 */
export async function scopeOf(deps: Pick<AnalysisDeps, 'listings' | 'requirements' | 'settings' | 'targets'>, ownerId: OwnerId) {
  // Only the current target role's listings: another search's are not this role's benchmark.
  const [listings, everyRecord, saved] = await Promise.all([listingsInSearch(deps, ownerId), deps.requirements.list(ownerId), deps.settings.get(ownerId, FOCUS_KEY)]);
  const mine = new Set(listings.map((l) => l.id));
  const records = everyRecord.filter((r) => mine.has(r.listingId));
  const held = (saved as { listingId?: unknown } | undefined)?.listingId;
  const wanted = typeof held === 'string' ? held : null;
  const focusId = wanted !== null && records.some((r) => r.listingId === wanted) && listings.some((l) => l.id === wanted) ? wanted : null;
  return focusId === null ? { listings, records, focusId, all: { listings, records } } : { listings: listings.filter((l) => l.id === focusId), records: records.filter((r) => r.listingId === focusId), focusId, all: { listings, records } };
}

export async function getFocus(deps: Pick<AnalysisDeps, 'listings' | 'requirements' | 'settings' | 'targets'>, ownerId: OwnerId): Promise<Focus> {
  const scope = await scopeOf(deps, ownerId);
  const read = new Set(scope.all.records.map((r) => r.listingId));
  const options = scope.all.listings
    .filter((l) => read.has(l.id))
    .map((l) => ({ id: l.id, title: l.title.slice(0, 200), company: l.company.slice(0, 200), location: (l.location ?? '').slice(0, 200) }))
    .sort((a, b) => a.company.localeCompare(b.company) || a.title.localeCompare(b.title));
  return { listingId: scope.focusId, options };
}

/** Points the Gaps and Roadmap pages at one listing, or back at all of them with null. Costs nothing by itself; the next run does. */
export async function saveFocus(deps: Pick<AnalysisDeps, 'listings' | 'requirements' | 'settings' | 'clock' | 'targets'>, ownerId: OwnerId, listingId: string | null): Promise<Focus> {
  if (listingId !== null) {
    const scope = await scopeOf(deps, ownerId);
    if (!scope.all.listings.some((l) => l.id === listingId)) throw new CoreError('not_found', 'That listing is no longer held.');
    if (!scope.all.records.some((r) => r.listingId === listingId)) throw new CoreError('analysis_not_ready', 'That listing has not been read yet. Choose “Read listings” on the Patterns page first.');
  }
  await deps.settings.set(ownerId, FOCUS_KEY, { listingId }, deps.clock());
  return getFocus(deps, ownerId);
}

export async function benchmarkOf(deps: AnalysisDeps, ownerId: OwnerId): Promise<Benchmark> {
  const { listings, records } = await scopeOf(deps, ownerId);
  return buildBenchmark(buildPatternReport(listings, records, ''));
}

export async function storedGapAnalysis(deps: Pick<AnalysisDeps, 'settings'>, ownerId: OwnerId): Promise<GapAnalysis | undefined> {
  const parsed = GapAnalysisSchema.safeParse(await deps.settings.get(ownerId, KEY));
  return parsed.success ? parsed.data : undefined;
}

// A different target role is a different search, with its own listings: the analysis of the old one does not carry over.
const sameResume = (analysis: GapAnalysis | undefined, resume: Resume | undefined, focusId: string | null, title: string | undefined) =>
  analysis !== undefined && resume !== undefined && analysis.resumeId === resume.id && analysis.resumeConfirmedAt === resume.textConfirmedAt && analysis.focusListingId === focusId && (title === undefined || searchKey(analysis.title) === searchKey(title));

// Rough sizes, used only to show an estimate before a run.
const CHARS_PER_TOKEN = 3.5;
const INSTRUCTIONS = 6 * 900 + 2500 + 700 + 900;
const OUTPUT_TOKENS = 3500 + 900 + 900 + 3000 + 1800 + 700 + 1500;

export async function getGapAnalysisStatus(deps: AnalysisDeps, model: Pick<ModelDeps, 'model'>, ownerId: OwnerId): Promise<GapAnalysisStatus> {
  const [resume, target, analysis, scope] = await Promise.all([deps.resumes.latest(ownerId), deps.targets.get(ownerId), storedGapAnalysis(deps, ownerId), scopeOf(deps, ownerId)]);
  const { records, focusId } = scope;
  const profile = resume ? await deps.profiles.get(ownerId, resume.id) : undefined;
  const price = PRICES[model.model];
  const inputTokens = INSTRUCTIONS + Math.round(((resume?.extractedText.length ?? 0) * 5 + JSON.stringify(profile?.data ?? {}).length) / CHARS_PER_TOKEN);
  return {
    analysis: analysis ? presentAnalysis(analysis, await getApplicantDetails(deps, ownerId)) : null,
    stale: analysis !== undefined && !sameResume(analysis, resume, focusId, target?.title),
    ready: { resumeConfirmed: Boolean(resume?.textConfirmedAt), profile: profile !== undefined, target: target !== undefined, listingsRead: records.length },
    estimate: { model: model.model, usd: price ? Math.round(((inputTokens * price[0] + OUTPUT_TOKENS * price[1]) / 1_000_000) * 100) / 100 : null },
  };
}

/**
 * Keeps how the person answers one objection: their own words, the suggested
 * rewording, an invented example, or nothing (skipped: the objection stands).
 * No request is made. An invented example is only ever used to try out what
 * the readers would say; it is never written into a resume.
 */
export async function answerObjection(deps: AnalysisDeps, ownerId: OwnerId, input: { objectionId: string; mode: FixMode | 'skip'; text?: string }): Promise<GapAnalysis> {
  const analysis = await storedGapAnalysis(deps, ownerId);
  const objection = analysis?.objections?.items.find((o) => o.id === input.objectionId);
  if (!analysis?.objections || !objection) throw new CoreError('not_found', 'That objection is no longer in the analysis. Run the analysis again.');
  if (objection.kind === 'new_work' && input.mode !== 'skip') throw new CoreError('invalid_settings', 'Only new work answers this one: it is for the additions, not for rewording.');
  const text = input.mode === 'mine' ? (input.text ?? '').trim().replace(/\s+/g, ' ') : input.mode === 'suggested' ? objection.suggestion : input.mode === 'example' ? objection.example : '';
  if (input.mode !== 'skip' && (text.length < 3 || text.length > 300)) {
    throw new CoreError('invalid_settings', input.mode === 'mine' ? 'Enter the line as it should read on your resume, up to 300 characters.' : 'There is nothing to use for this one; enter your own words or skip it.');
  }
  objection.choice = input.mode === 'skip' ? null : { mode: input.mode, text };
  analysis.objections.choicesAt = deps.clock().toISOString();
  const saved = GapAnalysisSchema.parse(analysis);
  await deps.settings.set(ownerId, KEY, saved, deps.clock());
  return presentAnalysis(saved, await getApplicantDetails(deps, ownerId));
}

export const fieldsOfPlan = (plan: InvestmentPlan): AdditionField[] => [
  ...(plan.skills ? (['skill'] as const) : []),
  ...(plan.education.certification ? (['certification'] as const) : []),
  ...(plan.education.bachelors ? (['bachelors'] as const) : []),
  ...(plan.education.masters ? (['masters'] as const) : []),
  ...(plan.projects ? (['project'] as const) : []),
  ...(plan.workExperience ? (['work_experience'] as const) : []),
];

/**
 * Runs one step of the analysis and keeps its result. The interface calls the
 * steps in turn, so progress shows and a failed step can be run again alone.
 * A result for the same resume, benchmark and settings is reused, not paid for twice.
 */
export async function runAnalysisStep(deps: AnalysisDeps, model: ModelDeps, ownerId: OwnerId, step: AnalysisStep, competition?: Competition, rivalFrom: 'hired' | 'general' = 'hired', rivalCompany = ''): Promise<{ analysis: GapAnalysis; reused: boolean }> {
  const resume = await deps.resumes.latest(ownerId);
  if (!resume?.textConfirmedAt) throw new CoreError('text_not_confirmed', 'Upload your resume and confirm its text first, on the Resume page.');
  const target: Target | undefined = await deps.targets.get(ownerId);
  if (!target) throw new CoreError('target_missing', 'Set your target role first, on the Target role page.');
  const benchmark = await benchmarkOf(deps, ownerId);
  if (benchmark.sampleSize === 0) {
    throw new CoreError('analysis_not_ready', 'No listings have been read yet, or the one you chose asks for nothing that could be read. Collect listings, then choose "Read listings" on the Patterns page.');
  }

  const before = await storedGapAnalysis(deps, ownerId);
  // A changed resume starts a new analysis: nothing from the old text is carried over.
  const { focusId } = await scopeOf(deps, ownerId);
  const analysis: GapAnalysis = sameResume(before, resume, focusId, target.title)
    ? { ...before!, title: target.title }
    : { title: target.title, competition: before?.competition ?? 'typical', resumeId: resume.id, resumeConfirmedAt: resume.textConfirmedAt, focusListingId: focusId, rival: null, consensus: null, match: null, readings: [], objections: null, additions: null };
  const at = deps.clock().toISOString();
  // True when the stored answer for the same inputs was used: nothing was sent and nothing charged.
  let reused = false;
  const resumeText = withoutContact(resume.extractedText);
  const targetFields = { title: target.title, level: target.level, employmentType: target.employmentType };
  const requirementItems = benchmark.requirements.map(item('r', benchmark.sampleSize));
  const share = (p: Pattern) => (p.required + p.preferred) / benchmark.sampleSize;

  if (step === 'match') {
    const knockoutItems = benchmark.knockouts.map(item('k', benchmark.sampleSize));
    const { output, reused: kept } = await runModelTask(model, ownerId, matchBenchmarkTask, { resumeText, requirements: requirementItems, knockouts: knockoutItems });
    const answers = new Map(output.requirements.map((r) => [r.id, r]));
    const checks = new Map(output.knockouts.map((k) => [k.id, k]));
    const matches: RequirementMatch[] = benchmark.requirements.map((p, i) => {
      const answer = answers.get(requirementItems[i]!.id);
      // A requirement the answer left out is treated as not shown, never as covered.
      const coverage = answer?.coverage ?? 'missing';
      return { key: p.key, kind: p.kind, name: p.name, listings: p.required + p.preferred, required: p.required, share: share(p), coverage, evidence: coverage === 'missing' ? '' : (answer?.evidence ?? ''), note: answer?.note ?? '' };
    });
    const knockouts: KnockoutCheck[] = benchmark.knockouts.map((p, i) => {
      const answer = checks.get(knockoutItems[i]!.id);
      return { key: p.key, name: p.name, listings: p.required + p.preferred, share: share(p), status: answer?.status ?? 'unknown', note: answer?.note ?? '', topic: 'other', fromDetails: false };
    });
    reused = kept;
    // An answer that was reused keeps the time it was really worked out.
    const same = kept && analysis.match !== null;
    analysis.match = { sampleSize: benchmark.sampleSize, matches, knockouts, ranAt: same ? analysis.match!.ranAt : at };
    // Additions were worked out from the earlier match.
    if (!same) {
      analysis.additions = null;
      analysis.rival = null;
    }
  } else if (step === 'recruiter' || step === 'hiring_manager') {
    const lens: Lens = step;
    // The bar the reader applies: the one asked for, else the one last used.
    const bar = competition ?? analysis.competition;
    analysis.competition = bar;
    const { output, reused: kept } = await runModelTask(model, ownerId, lens === 'recruiter' ? recruiterTask : hiringManagerTask, { target: targetFields, resumeText, requirements: requirementItems, competition: bar });
    reused = kept;
    // A new reading puts the joint verdict out of date.
    if (!kept || analysis.consensus?.competition !== bar) analysis.consensus = null;
    // And the sorted objections, which were drawn from the earlier readings.
    if (!kept || analysis.objections?.competition !== bar) analysis.objections = null;
    analysis.readings = [...analysis.readings.filter((r) => r.lens !== lens), { ...output, lens, readAt: (kept && analysis.readings.find((r) => r.lens === lens && r.competition === bar)?.readAt) || at, competition: bar }].sort((a, b) => (a.lens === 'recruiter' ? -1 : 1) - (b.lens === 'recruiter' ? -1 : 1));
  } else if (step === 'consensus') {
    const recruiter = analysis.readings.find((r) => r.lens === 'recruiter');
    const manager = analysis.readings.find((r) => r.lens === 'hiring_manager');
    if (!recruiter || !manager || recruiter.competition !== manager.competition) {
      throw new CoreError('analysis_not_ready', 'Run both readings at the same setting first; the joint verdict is written from the two of them.');
    }
    const notes = (r: typeof recruiter) => ({ verdict: r.verdict, summary: r.summary, reasons: r.reasons });
    const { output, reused: kept } = await runModelTask(model, ownerId, consensusTask, {
      target: targetFields,
      competition: recruiter.competition,
      resumeText,
      recruiter: notes(recruiter),
      hiringManager: notes(manager),
    });
    reused = kept;
    const agreed = recruiter.verdict === manager.verdict;
    analysis.consensus = {
      competition: recruiter.competition,
      // Two readers who agree cannot jointly decide the opposite, whatever the answer says.
      verdict: agreed ? recruiter.verdict : output.verdict,
      agreed,
      statement: output.statement,
      settled: agreed ? '' : output.settled,
      strengths: output.strengths.filter((s) => s.trim() !== ''),
      concerns: output.concerns.filter((s) => s.trim() !== ''),
      change: output.change,
      ranAt: kept && analysis.consensus ? analysis.consensus.ranAt : at,
    };
  } else if (step === 'objections') {
    const bar = analysis.competition;
    const readings = analysis.readings.filter((r) => r.competition === bar);
    if (readings.length < 2) throw new CoreError('analysis_not_ready', 'Run both readings at the same setting first; the objections are theirs.');
    const reasons = readings.flatMap((r) => r.reasons.filter((x) => x.weighs === 'against').map((x) => ({ lens: r.lens, point: x.point, evidence: x.evidence })));
    if (reasons.length === 0) {
      // Readers with nothing against the resume leave nothing to sort, and nothing is sent.
      analysis.objections = { items: [], competition: bar, ranAt: at, choicesAt: at };
      reused = true;
    } else {
      const { output, reused: kept } = await runModelTask(model, ownerId, sortObjectionsTask, { target: targetFields, resumeText, reasons: reasons.slice(0, 16) });
      reused = kept;
      const same = kept && analysis.objections?.competition === bar;
      const earlier = new Map((same ? analysis.objections!.items : []).map((o) => [o.point, o.choice]));
      const items: Objection[] = output.objections.map((o, i) => {
        // A quote that is not in the resume is dropped: a fix is only ever placed against real words.
        // And it is widened to the whole sentence or bullet, so the person sees exactly what a fix would replace.
        const quote = o.quote.trim() === '' ? '' : wholeSentence(resumeText, o.quote);
        const fixable = o.kind !== 'new_work';
        return { id: `o${i + 1}`, point: o.point, quote, kind: o.kind, ask: fixable ? o.ask : '', suggestion: o.kind === 'reword' ? o.suggestion.trim() : '', example: fixable ? o.example.trim() : '', choice: earlier.get(o.point) ?? null };
      });
      analysis.objections = { items, competition: bar, ranAt: same ? analysis.objections!.ranAt : at, choicesAt: same ? analysis.objections!.choicesAt : at };
      // Additions were aimed at the earlier objections.
      if (!same) analysis.additions = null;
    }
  } else if (step === 'rival') {
    const bar = competition ?? analysis.competition;
    analysis.competition = bar;
    const considered = analysis.additions?.items ?? [];
    // Counts from people who hold the job, when the user has gathered them for this role (RR-51).
    // The user may ask for the general rival, invented from the listings, even when counts are held.
    // With one listing in focus, counts gathered for that listing's own company come first.
    const focused = await scopeOf(deps, ownerId);
    // The user may name the company outright (any company gathered on the Companies page); otherwise the focus listing's company is tried.
    const named = rivalCompany.trim();
    if (rivalFrom !== 'general' && named !== '' && !(await companyBaseline(deps, ownerId, named))?.stats) throw new CoreError('analysis_not_ready', `There are no counts of people who hold this job at ${named.slice(0, 80)}. Gather them on the Companies page first, or choose another rival.`);
    const atCompany = rivalFrom === 'general' ? null : named !== '' ? await companyBaseline(deps, ownerId, named) : focused.focusId === null ? null : await companyBaseline(deps, ownerId, focused.listings[0]?.company ?? '');
    const hired = rivalFrom === 'general' ? null : (atCompany?.stats ?? (await currentHiredBaseline(deps, ownerId))?.stats ?? null);
    const hiredCompany = atCompany?.stats ? atCompany.company : '';
    const sent = { target: targetFields, competition: bar, resumeText, requirements: requirementItems, additions: considered.map((a) => ({ id: a.id, field: a.field, name: a.name })) };
    // With counts, the rival is the average of those people; without, it is invented from the listings as before.
    const { output, reused: kept }: { output: RivalOutput & { typical?: string[] }; reused: boolean } = hired
      ? await runModelTask(model, ownerId, hiredRivalTask, { ...sent, hired: baselineLines(hired), people: hired.people })
      : await runModelTask(model, ownerId, rivalTask, sent);
    // Only lines the rival really has can be marked as following the counts.
    const lines = new Set([output.rival.education, ...output.rival.experience]);
    const typical = [...new Set(output.typical ?? [])].filter((line) => lines.has(line));
    reused = kept;
    const names = new Map(considered.map((a) => [a.id, a.name]));
    const seen = new Set<string>();
    const areas = output.areas
      // Each area once, in a fixed order, whatever the answer repeats.
      .filter((a) => !seen.has(a.area) && seen.add(a.area))
      .sort((a, b) => RIVAL_AREAS.indexOf(a.area) - RIVAL_AREAS.indexOf(b.area))
      .map((a) => ({
        ...a,
        // Only additions that were really proposed, and none for an area already won.
        closes: a.winner === 'you' ? [] : [...new Set(a.closes)].map((id) => names.get(id)).filter((n) => n !== undefined),
      }));
    const same = kept && analysis.rival?.competition === bar;
    analysis.rival = { competition: bar, rival: output.rival, areas, winner: output.winner, summary: output.summary, ranAt: same ? analysis.rival!.ranAt : at, basedOnHired: hired?.people ?? null, hiredCompany, typical };
  } else {
    if (!analysis.match) throw new CoreError('analysis_not_ready', 'Run the match against the listings first; the additions are worked out from what it finds missing.');
    const profile = await deps.profiles.get(ownerId, resume.id);
    if (!profile) throw new CoreError('profile_missing', 'Build your profile from your resume first, on the Profile page.');
    const { plan, totalHours } = await getInvestmentPlan(deps, ownerId);
    const fields = fieldsOfPlan(plan);
    // A driving licence or a background check is a condition of the job, not something to plan for.
    const open = analysis.match.matches.filter((m) => m.coverage !== 'exact' && !isStandardCondition(m.name));
    const gaps = open.map((m, i) => ({ id: `g${i + 1}`, kind: m.kind, name: m.name, percent: Math.round(m.share * 100), coverage: m.coverage as 'near' | 'missing', ...(isGeneralTrait(m.kind, m.name) ? { trait: true } : {}) }));
    let items: Addition[] = [];
    let keptAdditions = false;
    // What the readers held against the resume that rewording cannot answer: work to do, or a result to earn.
    // An objection the person has answered with their own words no longer needs an addition.
    const unanswered = (analysis.objections?.items ?? []).filter((o) => o.kind !== 'reword' && o.choice?.mode !== 'mine');
    const objections = unanswered.map((o) => ({ id: o.id, point: o.point }));
    const points = new Map(unanswered.map((o) => [o.id, o.point]));
    if ((gaps.length > 0 || objections.length > 0) && fields.length > 0) {
      const { contact: _contact, ...background } = profile.data;
      const { output, reused: kept } = await runModelTask(model, ownerId, proposeAdditionsTask, {
        target: targetFields,
        background,
        gaps,
        objections,
        fields,
        college: plan.education.bachelors || plan.education.masters ? plan.education.college : '',
        budgetHours: totalHours,
        hoursPerWeek: plan.hoursPerWeek,
      });
      keptAdditions = kept;
      const byId = new Map(gaps.map((g, i) => [g.id, open[i]!]));
      items = output.additions
        // Only fields the user switched on, whatever the answer says.
        .filter((a) => fields.includes(a.field))
        .map((a) => ({ ...a, evidence: [...new Set(a.covers)].map((id) => byId.get(id)).filter((m) => m !== undefined), answered: [...new Set(a.answers)].map((id) => points.get(id)).filter((p) => p !== undefined) }))
        // An addition must rest on a requirement the listings really ask for, or on an objection a reader really raised.
        .filter((a) => a.evidence.length > 0 || a.answered.length > 0)
        // And on something concrete: not on general traits alone.
        .filter((a) => a.answered.length > 0 || a.evidence.some((m) => !isGeneralTrait(m.kind, m.name)))
        .map((a, i): Addition => ({
          id: `a${i + 1}`,
          field: a.field,
          name: a.name,
          what: a.what,
          effortHours: a.effortHours,
          prerequisites: a.prerequisites.filter((p) => p.trim() !== ''),
          answers: a.answered,
          evidence: a.evidence.map((m) => ({ key: m.key, name: m.name, kind: m.kind, listings: m.listings, required: m.required, share: m.share })),
          fitsBudget: a.effortHours <= totalHours,
        }));
    }
    reused = keptAdditions;
    // The rival's comparison names additions, so new additions put it out of date.
    if (!keptAdditions) analysis.rival = null;
    analysis.additions = { items, fields, budgetHours: totalHours, ranAt: keptAdditions && analysis.additions ? analysis.additions.ranAt : at };
  }

  const saved = GapAnalysisSchema.parse(analysis);
  await deps.settings.set(ownerId, KEY, saved, deps.clock());
  return { analysis: presentAnalysis(saved, await getApplicantDetails(deps, ownerId)), reused };
}
