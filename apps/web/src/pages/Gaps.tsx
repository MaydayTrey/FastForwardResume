import { useEffect, useState } from 'react';
import { FocusPicker } from './FocusPicker';
import { HiredBaseline } from './HiredBaseline.tsx';
import { FixFirst } from './FixFirst.tsx';
import type { AdditionField, AnalysisStep, Competition, HiredBaselineState, RivalArea, RivalComparison, Coverage, GapAnalysis, GapAnalysisStatus, KnockoutCheck, KnockoutTopic, Lens, LensReading, Consensus as ConsensusRecord } from '@ffr/contract';
import { api } from '../api.ts';
import { message, when } from '../util.ts';
import { KIND_LABELS } from './Patterns.tsx';

const STEPS: { step: AnalysisStep; doing: string; name: string }[] = [
  { step: 'match', doing: 'Checking your resume against what the listings ask for', name: 'the match' },
  { step: 'recruiter', doing: 'Reading it as a recruiter', name: 'the recruiter reading' },
  { step: 'hiring_manager', doing: 'Reading it as a hiring manager', name: 'the hiring manager reading' },
  { step: 'consensus', doing: 'The two readers are conferring on a joint verdict', name: 'the joint verdict' },
  { step: 'objections', doing: 'Sorting what the readers held against it into what you can fix', name: 'the fix-first list' },
  { step: 'additions', doing: 'Working out additions that answer the readers and the listings', name: 'the additions' },
  { step: 'rival', doing: 'Sketching a typical rival and comparing you with them', name: 'the rival comparison' },
];
const AREAS: Record<RivalArea, string> = { skills: 'Skills the listings ask for', experience: 'Experience', projects: 'Projects', education: 'Education', results: 'Evidence of results' };
const COVERAGE: Record<Coverage, { label: string; note: string }> = {
  missing: { label: 'Missing', note: 'Nothing in your resume shows these.' },
  near: { label: 'Near', note: 'Your resume shows something close, in other words. A keyword search may miss it; often a wording change fixes it.' },
  exact: { label: 'Exact', note: 'Your resume states these in the words the listings use.' },
};
const LENSES: Record<Lens, { title: string; model: string }> = {
  recruiter: { title: 'Recruiter skim', model: 'Modelled on a recruiter’s first screen: under a minute, top of the page first, looking for the title, level and must-have keywords.' },
  hiring_manager: { title: 'Hiring manager', model: 'Modelled on the manager’s read of a resume the recruiter passed on: a few minutes, looking for proof you can do the work.' },
};
const COMPETITION: Record<Competition, { label: string; applicants: string; note: string }> = {
  few: { label: 'Few applicants', applicants: 'under 25', note: 'Under 25 applicants, as at a small or local employer; about 1 in 3 advances. A plausible match advances.' },
  typical: { label: 'Typical', applicants: '25 to 100', note: '25 to 100 applicants; about 1 in 8 advances. Only the stronger resumes advance.' },
  high: { label: 'Highly competitive', applicants: '100+', note: 'More than 100 applicants, as at a sought-after employer; about 1 in 30 advances. Reject is the default: a solid resume is turned down, and only something few applicants have advances.' },
};
const FIELDS: Record<AdditionField, string> = { skill: 'Skill', certification: 'Certification', bachelors: 'Bachelor’s degree', masters: 'Master’s degree', project: 'Project', work_experience: 'Work experience' };
const KNOCKOUT: Record<KnockoutCheck['status'], string> = { unmet: 'Not met', unknown: 'Check yourself', met: 'Met' };
const TOPICS: Record<KnockoutTopic, string> = { authorization: 'Work authorisation', location: 'Place, travel and relocation', screening: 'Background and drug screening', driving: 'Driving and vehicle', physical: 'Physical demands', dates: 'Dates and availability', other: 'Other' };
/** Topics a resume can reasonably state; the rest are standard terms answered on the application form. */
const RESUME_CAN_ANSWER: KnockoutTopic[] = ['dates', 'other'];
const pct = (share: number) => `${Math.round(share * 100)}%`;
const hours = (h: number) => (h >= 2000 ? `${(h / 2000).toFixed(1).replace('.0', '')} years full-time` : `${h.toLocaleString()} hours`);

/** A thumbs-up (green, counts for you) or thumbs-down (red, counts against). The words are kept for screen readers. */
function Thumb({ up }: { up: boolean }) {
  return (
    <span className={`thumb ${up ? 'up' : 'down'}`}>
      <svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
        {up ? (
          <path d="M14 9V5a3 3 0 0 0-3-3l-4 9v11h11.28a2 2 0 0 0 2-1.7l1.38-9a2 2 0 0 0-2-2.3zM7 22H4a2 2 0 0 1-2-2v-7a2 2 0 0 1 2-2h3" />
        ) : (
          <path d="M10 15v4a3 3 0 0 0 3 3l4-9V2H5.72a2 2 0 0 0-2 1.7l-1.38 9a2 2 0 0 0 2 2.3zm7-13h2.67A2.31 2.31 0 0 1 22 4v7a2.31 2.31 0 0 1-2.33 2H17" />
        )}
      </svg>
      <span className="sr-only">{up ? 'For: ' : 'Against: '}</span>
    </span>
  );
}

/**
 * The two readers' verdicts brought together. Worked out by rule from the two
 * readings, with no further model call: a resume reaches an interview only if
 * the recruiter passes it on and the hiring manager then advances it.
 */
function Consensus({ readings }: { readings: LensReading[] }) {
  const recruiter = readings.find((r) => r.lens === 'recruiter');
  const manager = readings.find((r) => r.lens === 'hiring_manager');
  if (!recruiter || !manager) return null;
  const advance = recruiter.verdict === 'advance' && manager.verdict === 'advance';
  const agree = recruiter.verdict === manager.verdict;
  const line = advance
    ? 'Both would move you forward: the recruiter passes your resume on and the hiring manager would interview you.'
    : agree
      ? 'Both would turn this resume down. It would stop at the recruiter’s screen, and the hiring manager would not have advanced it either.'
      : recruiter.verdict === 'advance'
        ? 'Split. The recruiter would pass your resume on, but the hiring manager would not interview you, so it stops there.'
        : 'Split. The hiring manager would have interviewed you, but the recruiter screens first and would not pass your resume on, so the manager never sees it.';
  const pick = (weighs: 'for' | 'against') =>
    [recruiter, manager].flatMap((r) => r.reasons.filter((x) => x.weighs === weighs).slice(0, 2).map((x) => ({ who: LENSES[r.lens].title, point: x.point })));
  const blocker = advance ? undefined : (recruiter.verdict === 'reject' ? recruiter : manager);
  const fix = blocker?.reasons.find((x) => x.weighs === 'against');
  const sameBar = recruiter.competition === manager.competition;
  return (
    <div className={`consensus verdict-${advance ? 'advance' : 'reject'}`}>
      <h3>
        Their joint verdict <span className={`status verdict-${advance ? 'advance' : 'reject'}`}>{advance ? 'Interview' : 'No interview'}</span>{' '}
        <span className="badge">{agree ? 'They agree' : 'They disagree'}</span>
      </h3>
      <p>{line}</p>
      <div className="consensus-cols">
        <div>
          <p className="fine"><strong>What counts for you</strong></p>
          <ul className="plain reasons">
            {pick('for').map((x, i) => <li key={i} className="weighs-for"><Thumb up /><div>{x.point} <span className="fine">· {x.who}</span></div></li>)}
            {pick('for').length === 0 && <li className="fine">Neither reader gave a reason for.</li>}
          </ul>
        </div>
        <div>
          <p className="fine"><strong>What counts against you</strong></p>
          <ul className="plain reasons">
            {pick('against').map((x, i) => <li key={i} className="weighs-against"><Thumb up={false} /><div>{x.point} <span className="fine">· {x.who}</span></div></li>)}
            {pick('against').length === 0 && <li className="fine">Neither reader gave a reason against.</li>}
          </ul>
        </div>
      </div>
      {blocker && fix && <p className="callout"><strong>What would change it:</strong> answer the {LENSES[blocker.lens].title.toLowerCase()}’s main objection. {fix.point}</p>}
      <p className="fine">
        A quick summary by rule (an interview needs the recruiter to pass the resume on and the hiring manager to advance it). Run again for the verdict the two write together.
        {!sameBar && ' The two readings were made at different settings; run again so both use the same one.'}
      </p>
    </div>
  );
}

/**
 * RR-18: the lenses side by side. The keyword match counts requirements; the
 * two readers judge the whole page. A row where they pull apart is marked.
 */
function LensCompare({ analysis }: { analysis: GapAnalysis }) {
  const recruiter = analysis.readings.find((r) => r.lens === 'recruiter');
  const manager = analysis.readings.find((r) => r.lens === 'hiring_manager');
  if (!recruiter || !manager) return null;
  const matches = analysis.match?.matches ?? [];
  const stated = matches.filter((m) => m.coverage === 'exact').length;
  const near = matches.filter((m) => m.coverage === 'near').length;
  const share = matches.length ? (stated + near / 2) / matches.length : null;
  const keyword = share === null ? null : share >= 0.5 ? 'advance' : 'reject';
  const readersSplit = recruiter.verdict !== manager.verdict;
  const keywordSplit = keyword !== null && (keyword !== recruiter.verdict || keyword !== manager.verdict);
  const points = (r: LensReading, weighs: 'for' | 'against') => r.reasons.filter((x) => x.weighs === weighs).map((x) => x.point);
  const missing = matches.filter((m) => m.coverage === 'missing').slice(0, 4).map((m) => m.name);
  const shown = matches.filter((m) => m.coverage === 'exact').slice(0, 4).map((m) => m.name);
  return (
    <div className="compare">
      {(readersSplit || keywordSplit) && <p className="compare-flag"><span className="badge differ">They differ</span> The three do not agree on your resume; the note under the cards says what that means.</p>}
      <div className="compare-grid">
        {[
          { title: 'Keyword match', sub: 'A search for the listings’ own words', verdict: keyword, label: keyword === 'advance' ? 'Likely found' : 'Likely missed', detail: share === null ? 'Not run' : `Shows ${pct(share)} of ${matches.length} requirements`, pros: shown, cons: missing },
          { title: 'Recruiter skim', sub: 'Under a minute, top of the page first', verdict: recruiter.verdict, label: recruiter.verdict === 'advance' ? 'Advance' : 'Reject', detail: '', pros: points(recruiter, 'for'), cons: points(recruiter, 'against') },
          { title: 'Hiring manager', sub: 'A few minutes, looking for proof', verdict: manager.verdict, label: manager.verdict === 'advance' ? 'Advance' : 'Reject', detail: '', pros: points(manager, 'for'), cons: points(manager, 'against') },
        ].map((c) => (
          <article key={c.title} className={`compare-card verdict-${c.verdict ?? 'none'}`}>
            <header>
              <h3>{c.title}</h3>
              {c.verdict ? <span className={`status verdict-${c.verdict}`}>{c.label}</span> : <span className="fine">Not run</span>}
              <p className="fine">{c.detail || c.sub}</p>
            </header>
            <section className="part for">
              <span className="part-label">Counts for you</span>
              {c.pros.length ? <ul className="plain">{c.pros.map((p, k) => <li key={k}>{p}</li>)}</ul> : <p className="fine">Nothing named</p>}
            </section>
            <section className="part against">
              <span className="part-label">Counts against</span>
              {c.cons.length ? <ul className="plain">{c.cons.map((p, k) => <li key={k}>{p}</li>)}</ul> : <p className="fine">Nothing named</p>}
            </section>
          </article>
        ))}
      </div>
      {(readersSplit || keywordSplit) && (
        <p className="callout warn">
          <strong>Where they disagree.</strong>{' '}
          {readersSplit && `The recruiter would ${recruiter.verdict === 'advance' ? 'pass your resume on' : 'turn it down'} and the hiring manager would ${manager.verdict === 'advance' ? 'interview you' : 'not'}. `}
          {keywordSplit && (keyword === 'reject' ? 'A keyword search would likely miss your resume even though a person reading it would advance it: the wording, not the substance, is the gap. Use the listings’ own words for what you have done.' : 'Your resume has the keywords, but a person reading it is not convinced: the words are there without enough proof behind them.')}
        </p>
      )}
    </div>
  );
}

/** The joint verdict the two readers wrote after conferring (one model request). */
function JointVerdict({ consensus }: { consensus: ConsensusRecord }) {
  const advance = consensus.verdict === 'advance';
  return (
    <div className={`consensus verdict-${advance ? 'advance' : 'reject'}`}>
      <h3>
        Their joint verdict <span className={`status verdict-${advance ? 'advance' : 'reject'}`}>{advance ? 'Interview' : 'No interview'}</span>{' '}
        <span className="badge">{consensus.agreed ? 'They agreed from the start' : 'They disagreed, then settled it'}</span>
      </h3>
      <p className="consensus-statement">{consensus.statement}</p>
      {consensus.settled && <p><strong>How they settled it:</strong> {consensus.settled}</p>}
      <div className="consensus-cols">
        <div>
          <p className="fine"><strong>What both stand behind</strong></p>
          <ul className="plain reasons">
            {consensus.strengths.map((x, i) => <li key={i} className="weighs-for"><Thumb up /><div>{x}</div></li>)}
            {consensus.strengths.length === 0 && <li className="fine">Nothing both would stand behind.</li>}
          </ul>
        </div>
        <div>
          <p className="fine"><strong>What both hold against it</strong></p>
          <ul className="plain reasons">
            {consensus.concerns.map((x, i) => <li key={i} className="weighs-against"><Thumb up={false} /><div>{x}</div></li>)}
            {consensus.concerns.length === 0 && <li className="fine">Nothing both hold against it.</li>}
          </ul>
        </div>
      </div>
      {consensus.change && <p className="callout"><strong>What would change it most:</strong> {consensus.change}</p>}
      <p className="fine">
        Written by the model from the two readings above and your resume, at the “{COMPETITION[consensus.competition].label}” setting ({COMPETITION[consensus.competition].applicants} applicants), {when(consensus.ranAt)}. Like the readings, it is a model of how such a conversation goes, not a real decision.
      </p>
    </div>
  );
}

type Winner = 'you' | 'even' | 'rival';
const TONE = { you: 'win', even: 'even', rival: 'lose' } as const;
const TAG = { you: 'You win', even: 'Even', rival: 'Rival wins' } as const;

/**
 * The rival's resume drawn as a page, each section outlined by who wins that
 * area (green you, yellow even, red the rival), with the explanation to its
 * right. The three boxes above are filters: none pressed shows every outline.
 */
function RivalResume({ comparison }: { comparison: RivalComparison }) {
  const { rival, areas } = comparison;
  const people = comparison.basedOnHired;
  const [only, setOnly] = useState<Winner[]>([]);
  const of = (area: RivalArea) => areas.find((a) => a.area === area);
  const results = of('results');
  const sections: { area: RivalArea; heading: string; lines: string[]; inline?: boolean; note?: string }[] = [
    { area: 'education', heading: 'Education', lines: rival.education ? [rival.education] : [] },
    { area: 'experience', heading: 'Experience', lines: rival.experience },
    { area: 'projects', heading: 'Projects', lines: rival.projects },
    { area: 'skills', heading: 'Skills', lines: rival.skills.length > 0 ? [rival.skills.join(' · ')] : [], inline: true },
    ...(results ? [{ area: 'results' as const, heading: 'Evidence of results', lines: results.theirs ? [results.theirs] : [], inline: true, note: 'Numbers, users and outcomes stated anywhere on the page.' }] : []),
  ];
  const count = (winner: Winner) => areas.filter((a) => a.winner === winner).length;
  const toggle = (winner: Winner) => setOnly((now) => (now.includes(winner) ? now.filter((x) => x !== winner) : [...now, winner]));
  // With a filter pressed, only the sections with that outcome are shown, on the page and beside it.
  const visible = sections.map((section) => ({ ...section, result: of(section.area) })).filter(({ result }) => only.length === 0 || (result !== undefined && only.includes(result.winner)));
  return (
    <>
      <div className="legend" role="group" aria-label="Show only these outcomes">
        {(['you', 'even', 'rival'] as const).map((winner) => (
          <button key={winner} type="button" className={`chip tone-${TONE[winner]}`} aria-pressed={only.includes(winner)} disabled={count(winner) === 0} onClick={() => toggle(winner)}>
            <span className="swatch" /> {TAG[winner]} <span className="count">{count(winner)}</span>
          </button>
        ))}
        <span className="fine">{only.length === 0 ? 'Showing every section. Click a box to show only those sections.' : <button type="button" className="link" onClick={() => setOnly([])}>Show all</button>}</span>
      </div>
      <div className="sheet">
        <article className="paper" aria-label="The rival's resume">
          <header>
            <p className="paper-name">{people ? 'Ideal rival' : 'Typical rival'}</p>
            <p className="paper-line">{rival.headline}</p>
            <p className="paper-note">{people ? 'Built from people who hold this job · not a real person' : 'Invented applicant · not a real person'}</p>
          </header>
          {visible.map(({ area, heading, lines, inline, note, result }) => (
            <section key={area} className={`paper-section tone-${result ? TONE[result.winner] : 'none'}`}>
              <h3>{heading}</h3>
              {lines.length === 0 ? <p>{result?.theirs || 'Nothing listed.'}</p> : inline ? <p>{lines[0]}</p> : <ul>{lines.map((line, i) => <li key={i}>{line}</li>)}</ul>}
              {note && <p className="paper-note">{note}</p>}
            </section>
          ))}
          {visible.length < sections.length && <p className="paper-note paper-cut">{sections.length - visible.length} other section{sections.length - visible.length === 1 ? '' : 's'} hidden by the filter.</p>}
        </article>
        <div className="notes">
          {visible.map(({ area, heading, result }) => result && (
            <aside key={area} className={`versus tone-${TONE[result.winner]}`}>
              <p className="versus-head"><strong>{heading}</strong> <span className="tag">{TAG[result.winner]}</span></p>
              <p><strong>Yours:</strong> {result.yours || 'Nothing shown.'}</p>
              <p>{result.why}</p>
              {result.closes.length > 0 && <p><strong>Would help:</strong> {result.closes.join('; ')}</p>}
            </aside>
          ))}
        </div>
      </div>
    </>
  );
}

/** RR-15, RR-16, RR-20: how the resume reads against the listings, and what is worth adding. */
export function GapsPage({ keyConfigured }: { keyConfigured: boolean | undefined }) {
  const [status, setStatus] = useState<GapAnalysisStatus>();
  const [doing, setDoing] = useState('');
  const [error, setError] = useState<string>();
  const [competition, setCompetition] = useState<Competition>();
  const [rivalChoice, setRivalChoice] = useState<'hired' | 'general' | 'company'>();
  // Companies whose people were gathered on the Companies page: each can be the rival.
  const [gathered, setGathered] = useState<{ name: string; people: number }[]>([]);
  const [companyChoice, setCompanyChoice] = useState<string>();
  useEffect(() => { api.listCompanyInsights({}).then((r) => setGathered(r.companies.filter((c) => c.people > 0).map((c) => ({ name: c.name, people: c.people })))).catch(() => undefined); }, []);
  const [hired, setHired] = useState<HiredBaselineState>();
  /** What the last run did, so a run that finishes at once still says what happened. */
  const [outcome, setOutcome] = useState<{ sent: string[]; kept: string[]; bar: Competition }>();

  const load = () =>
    api
      .getGapAnalysis({})
      .then(setStatus)
      .catch((err) => setError(message(err)));
  useEffect(() => void load(), []);

  const bar: Competition = competition ?? status?.analysis?.competition ?? 'typical';
  // Which rival: the average of real people who hold the job, or a general one invented from the listings.
  const hiredReady = hired?.baseline?.stats != null;
  const usedCompany = status?.analysis?.rival?.hiredCompany ?? '';
  const rivalFrom: 'hired' | 'general' | 'company' = rivalChoice ?? (status?.analysis?.rival ? (usedCompany && gathered.some((c) => c.name === usedCompany) ? 'company' : status.analysis.rival.basedOnHired ? 'hired' : 'general') : hiredReady ? 'hired' : 'general');
  const rivalCompany = rivalFrom === 'company' ? (companyChoice ?? (gathered.some((c) => c.name === usedCompany) ? usedCompany : gathered[0]?.name)) : undefined;
  const run = async (steps: AnalysisStep[]) => {
    setError(undefined);
    setOutcome(undefined);
    const sent: string[] = [];
    const kept: string[] = [];
    try {
      for (const step of steps) {
        const { doing, name } = STEPS.find((s) => s.step === step)!;
        setDoing(doing);
        const { analysis, reused } = await api.runAnalysisStep({ step, competition: bar, rival: rivalFrom === 'general' ? 'general' : 'hired', ...(step === 'rival' && rivalCompany ? { rivalCompany } : {}) });
        (reused ? kept : sent).push(name);
        setStatus((s) => (s ? { ...s, analysis, stale: false } : s));
      }
      setOutcome({ sent, kept, bar });
    } catch (err) {
      setError(message(err));
    } finally {
      setDoing('');
      void load();
    }
  };

  if (!status) {
    return (
      <>
        <h1>Gaps</h1>
        {error ? <p className="error" role="alert">{error}</p> : <p className="fine">Loading…</p>}
      </>
    );
  }

  const { ready, estimate } = status;
  const analysis: GapAnalysis | null = status.stale ? null : status.analysis;
  const blockers = [
    !ready.resumeConfirmed && <>Upload your resume and confirm its text on the <a href="#resume">Resume</a> page.</>,
    !ready.profile && <>Build your profile on the <a href="#profile">Profile</a> page.</>,
    !ready.target && <>Set your target on the <a href="#target">Target role</a> page.</>,
    ready.listingsRead === 0 && <>Collect listings, then choose “Read listings” on the <a href="#patterns">Patterns</a> page. The listings read are what your resume is compared against.</>,
    keyConfigured === false && <>Add your API key in <a href="#setup">Setup</a>.</>,
  ].filter(Boolean);
  const all = STEPS.map((s) => s.step);
  const match = analysis?.match;
  const count = (c: Coverage) => match?.matches.filter((m) => m.coverage === c).length ?? 0;
  const knockouts = match?.knockouts ?? [];
  const flagged = knockouts.filter((k) => k.status === 'unmet' || (k.status === 'unknown' && RESUME_CAN_ANSWER.includes(k.topic)));
  const finePrint = knockouts.filter((k) => !flagged.includes(k) && !(k.status === 'met' && !k.fromDetails));
  const metByResume = knockouts.filter((k) => k.status === 'met' && !k.fromDetails).length;
  const finePrintTopics = (Object.keys(TOPICS) as KnockoutTopic[]).map((topic) => ({ topic, rows: finePrint.filter((k) => k.topic === topic) })).filter((g) => g.rows.length > 0);

  return (
    <>
      <h1>Gaps</h1>
      <p>
        How your resume reads against the listings you have collected, and what would be worth adding. Each reading is
        a <strong>model</strong> of one kind of reader, not the real system or person; use the evidence beside each
        finding to judge it yourself.
      </p>

      <section className="card">
        <FocusPicker disabled={doing !== ''} onChange={() => void load()} />
        <h2>Run the analysis</h2>
        {blockers.length > 0 ? (
          <>
            <p>Before it can run:</p>
            <ul>{blockers.map((b, i) => <li key={i}>{b}</li>)}</ul>
          </>
        ) : (
          <>
            <p className="fine">
              Compared against the <strong>{ready.listingsRead}</strong> listing{ready.listingsRead === 1 ? '' : 's'} read so far
              {ready.listingsRead > 1 && ready.listingsRead < 5 && '. That is a small sample: read more listings for shares you can rely on'}. Six
              requests to the model ({estimate.model}){estimate.usd !== null && <>, about <strong>${estimate.usd.toFixed(2)}</strong> in all</>}. It
              sends your resume text without your email and phone, and your profile without contact details. A part that has
              not changed is not paid for again.
            </p>
            {status.stale && <p className="callout">Your resume, or the listing you compare against, has changed since the last analysis, so its results are no longer shown. Run it again.</p>}
            <div className="dial" role="radiogroup" aria-label="How competitive the employer is">
              <span className="dial-label">The readers and the rival assume the employer is</span>
              {(Object.keys(COMPETITION) as Competition[]).map((c) => (
                <label key={c} className={c === bar ? 'chosen' : ''}>
                  <input type="radio" name="competition" checked={c === bar} disabled={doing !== ''} onChange={() => setCompetition(c)} /> {COMPETITION[c].label} <span className="fine">· {COMPETITION[c].applicants} applicants</span>
                </label>
              ))}
            </div>
            <p className="fine">
              {COMPETITION[bar].note} The applicant counts and advance rates are working figures, not measured ones. The setting moves only the line between advance and reject; the reasons stay as candid. The verdicts are a model following a description of how each reader works, not measured against real hiring decisions.
              {analysis && analysis.readings.length > 0 && analysis.readings.some((r) => r.competition !== bar) && ' Run again to re-read at this setting: only the two readings, their joint verdict and the rival are paid for.'}
            </p>
            <div className="dial" role="radiogroup" aria-label="Who the rival is">
              <span className="dial-label">Compare me with</span>
              <label className={rivalFrom === 'hired' ? 'chosen' : ''}>
                <input type="radio" name="rival-from" checked={rivalFrom === 'hired'} disabled={doing !== ''} onChange={() => setRivalChoice('hired')} /> Real people who hold this job <span className="fine">· {hiredReady ? `the strongest example from ${hired!.baseline!.stats!.people} profiles` : 'gather them first'}</span>
              </label>
              <label className={rivalFrom === 'company' ? 'chosen' : ''}>
                <input type="radio" name="rival-from" checked={rivalFrom === 'company'} disabled={doing !== '' || gathered.length === 0} onChange={() => setRivalChoice('company')} /> People who hold this job at one company <span className="fine">· {gathered.length === 0 ? 'gather them on the Companies page first' : `${gathered.length} gathered`}</span>
              </label>
              <label className={rivalFrom === 'general' ? 'chosen' : ''}>
                <input type="radio" name="rival-from" checked={rivalFrom === 'general'} disabled={doing !== ''} onChange={() => setRivalChoice('general')} /> A general rival <span className="fine">· invented from your listings</span>
              </label>
            </div>
            <div hidden={rivalFrom !== 'hired'}>
              <HiredBaseline usedByRival={analysis?.rival?.basedOnHired ?? null} onState={(next) => { setHired(next); if (next.baseline?.stats && !hiredReady && hired !== undefined) setRivalChoice('hired'); }} />
            </div>
            {rivalFrom === 'company' && (
              <div className="row spaced">
                <label className="field grow">
                  <span>Which company’s people</span>
                  <select value={rivalCompany ?? ''} disabled={doing !== ''} onChange={(e) => setCompanyChoice(e.target.value)}>
                    {gathered.map((c) => <option key={c.name} value={c.name}>{c.name} ({c.people} people)</option>)}
                  </select>
                </label>
                <p className="fine">The rival is the strongest applicant those people could plausibly include, written as one person, compared against what your listings ask for. Nothing is bought here; a run is one request, about 8 cents. <a href="#companies">Gather another company</a></p>
              </div>
            )}
            {rivalFrom === 'general' && <p className="fine">The rival is an estimate of the typical applicant who gets advanced, built from what your listings ask for. No data on real people is behind it, and nothing is bought.</p>}
            {rivalFrom === 'hired' && hired !== undefined && !hiredReady && <p className="fine">Until profiles are gathered, a run makes the general rival instead.</p>}
            <p>
              <button type="button" disabled={doing !== ''} onClick={() => void run(all)}>
                {doing ? 'Running…' : analysis ? 'Run again' : 'Run analysis'}
              </button>
            </p>
          </>
        )}
        {doing && <p className="callout" role="status" aria-live="polite">{doing}… This can take a minute.</p>}
        {outcome && !doing && (
          <p className="callout" role="status">
            {outcome.sent.length === 0 ? (
              <><strong>Nothing new to analyse.</strong> This resume, these listings and the “{COMPETITION[outcome.bar].label}” setting were already analysed, so the stored results are shown below. Nothing was sent and nothing was charged.</>
            ) : (
              <><strong>Done.</strong> Newly worked out at the “{COMPETITION[outcome.bar].label}” setting: {outcome.sent.join(', ')}.{outcome.kept.length > 0 && <> Unchanged, so reused at no charge: {outcome.kept.join(', ')}.</>}</>
            )}
          </p>
        )}
        {error && <p className="error" role="alert">{error}</p>}
      </section>

      {match && (
        <section className="card">
          <h2>Match against the listings</h2>
          <p className="fine">
            Modelled on an applicant tracking system’s keyword search and knockout questions. The {match.matches.length} requirements asked for most across {match.sampleSize} listing{match.sampleSize === 1 ? '' : 's'}. Checked {when(match.ranAt)}.
          </p>
          <p className="tally">
            <span className="status cov-exact">{count('exact')} exact</span> <span className="status cov-near">{count('near')} near</span> <span className="status cov-missing">{count('missing')} missing</span>
          </p>

          {flagged.length > 0 && (
            <>
              <h3>Knockout conditions to check <span className="count">{flagged.length}</span></h3>
              <p className="fine">A listing with one of these rejects an applicant who does not meet it, whatever their skills. These are the ones your resume contradicts or could state and does not.</p>
              <ul className="problems">
                {flagged.sort((a, b) => (a.status === 'unmet' ? -1 : 1) - (b.status === 'unmet' ? -1 : 1)).map((k) => (
                  <li key={k.key} className={k.status === 'unmet' ? 'sev-high' : 'sev-medium'}>
                    <p><span className="sev">{KNOCKOUT[k.status]}</span>{k.name} <span className="fine">· asked by {pct(k.share)} of listings ({k.listings} of {match.sampleSize})</span></p>
                    {k.note && <p className="fine">{k.note}</p>}
                  </li>
                ))}
              </ul>
            </>
          )}
          {metByResume > 0 && <p className="fine">Your resume shows {metByResume} other condition{metByResume === 1 ? ' is' : 's are'} met.</p>}
          {finePrintTopics.length > 0 && (
            <details className="fine-print">
              <summary>Standard conditions in the fine print <span className="count">{finePrint.length}</span></summary>
              <p className="fine">
                Usual terms of employment. No resume answers these and none belongs on one; the application form asks. Glance through for any that rule you out.
                Work authorisation, sponsorship and relocation are answered from the details you saved for application forms, which stay on this computer.
              </p>
              <table className="data">
                <tbody>
                  {finePrintTopics.map(({ topic, rows }) => (
                    <tr key={topic}>
                      <th scope="row">{TOPICS[topic]}<br /><span className="fine">up to {pct(Math.max(...rows.map((k) => k.share)))} of listings</span></th>
                      <td>
                        {rows.map((k) => (
                          <div key={k.key}>
                            {k.name} <span className="fine">· {k.listings} of {match.sampleSize}</span>
                            {k.fromDetails && <span className={k.status === 'met' ? 'ok' : 'error'}> · {k.note}</span>}
                          </div>
                        ))}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </details>
          )}

          {(['missing', 'near', 'exact'] as const).map((coverage) => {
            const rows = match.matches.filter((m) => m.coverage === coverage);
            if (rows.length === 0) return null;
            return (
              <div key={coverage}>
                <h3>{COVERAGE[coverage].label} <span className="count">{rows.length}</span></h3>
                <p className="fine">{COVERAGE[coverage].note}</p>
                <ul className="plain req-cards">
                  {rows.map((m) => (
                    <li key={m.key} className={`req-card ${coverage}`}>
                      <div className="req-head">
                        <strong>{m.name}</strong>
                        <span className="badge">{KIND_LABELS[m.kind]}</span>
                        <span className="asked" title="The share of the listings read that ask for this">
                          <strong>{pct(m.share)}</strong> of listings <span className="fine">({m.listings} of {match.sampleSize}{m.required > 0 && ` · ${m.required} require it`})</span>
                        </span>
                      </div>
                      {m.evidence && (
                        <div className="req-part">
                          <span className="part-label">In your resume</span>
                          <blockquote>“{m.evidence}”</blockquote>
                        </div>
                      )}
                      {m.note && (
                        <div className="req-part">
                          <span className="part-label">{coverage === 'near' ? 'What to change' : 'Note'}</span>
                          <p>{m.note}</p>
                        </div>
                      )}
                    </li>
                  ))}
                </ul>
              </div>
            );
          })}
        </section>
      )}

      {analysis && analysis.readings.length > 0 && (
        <section className="card">
          <h2>How two readers would take it</h2>
          <LensCompare analysis={analysis} />
          <div className="lenses">
            {analysis.readings.map((r) => (
              <article key={r.lens} className={`lens verdict-${r.verdict}`}>
                <h3>{LENSES[r.lens].title} <span className={`status verdict-${r.verdict}`}>{r.verdict === 'advance' ? 'Advance' : 'Reject'}</span></h3>
                <p className="fine">{LENSES[r.lens].model}</p>
                <p className="fine">Bar: <strong>{COMPETITION[r.competition].label}</strong> ({COMPETITION[r.competition].applicants} applicants) · read {when(r.readAt)}</p>
                <p>{r.summary}</p>
                <ul className="plain reasons">
                  {r.reasons.map((reason, i) => (
                    <li key={i} className={`weighs-${reason.weighs}`}>
                      <Thumb up={reason.weighs === 'for'} />
                      <div>
                        {reason.point}
                        {reason.evidence && <><br /><span className="fine">“{reason.evidence}”</span></>}
                      </div>
                    </li>
                  ))}
                </ul>
              </article>
            ))}
          </div>
          {analysis.consensus ? <JointVerdict consensus={analysis.consensus} /> : <Consensus readings={analysis.readings} />}
        </section>
      )}

      {analysis?.objections && <FixFirst analysis={analysis} onChange={(next) => setStatus((s) => (s ? { ...s, analysis: next } : s))} />}

      {analysis?.rival && (
        <section className="card breakout">
          <h2>You against a typical rival <span className={`status ${analysis.rival.winner === 'you' ? 'verdict-advance' : 'verdict-reject'}`}>{analysis.rival.winner === 'you' ? 'You would be picked' : 'The rival would be picked'}</span></h2>
          <p className="fine">
            {analysis.rival.basedOnHired
              ? <>The rival is the <strong>strongest applicant</strong> that the {analysis.rival.basedOnHired} people {analysis.rival.hiredCompany ? <>who hold the job at <strong>{analysis.rival.hiredCompany}</strong>, gathered on the Companies page,</> : 'gathered above'} could plausibly include, written as one person. It is not a real person: the history is drawn from counts of what those people had when they first started the job, and whatever their profiles do not show (degree, skills, results) is assumed to meet what your listings ask for when the employer is “{COMPETITION[analysis.rival.competition].label}” ({COMPETITION[analysis.rival.competition].applicants} applicants).</>
              : <>The rival is <strong>invented</strong>: an estimate of the typical applicant who gets advanced when the employer is “{COMPETITION[analysis.rival.competition].label}” ({COMPETITION[analysis.rival.competition].applicants} applicants), built from what your listings ask for. There is no data on real applicants behind it.</>} Sketched {when(analysis.rival.ranAt)}.
          </p>
          <p>{analysis.rival.summary}</p>
          <RivalResume comparison={analysis.rival} />
        </section>
      )}

      {analysis?.additions && (
        <section className="card">
          <h2>Additions worth considering <span className="count">{analysis.additions.items.length}</span></h2>
          <p className="fine">
            Things you could go and do, after which a true new line could go on your resume. They are aimed first at what the readers held against it, then at what the listings ask for. Only the parts you switched on in your <a href="#plan">Plan</a> appear:{' '}
            {analysis.additions.fields.map((f) => FIELDS[f]).join(', ') || 'none'}. Your plan allows {analysis.additions.budgetHours.toLocaleString()} hours. The hours are estimates. Most worthwhile first.
          </p>
          {analysis.additions.items.length === 0 && <p>Nothing to propose: either your resume already shows what the listings ask for, or no part of the resume is switched on in your plan.</p>}
          <ol className="addition-cards">
            {analysis.additions.items.map((a, i) => (
              <li key={a.id} className={`addition field-${a.field}`}>
                <p className="addition-top"><span className="rank">{i + 1}</span> <span className="badge">{FIELDS[a.field]}</span> <span className={`effort ${a.fitsBudget ? '' : 'over'}`}>About {hours(a.effortHours)}</span></p>
                <h3>{a.name}</h3>
                <p>{a.what}</p>
                {!a.fitsBudget && <p className="error">More than your plan’s {analysis.additions!.budgetHours.toLocaleString()} hours.</p>}
                <p className="fine"><strong>Needs first:</strong> {a.prerequisites.length > 0 ? a.prerequisites.join('; ') : 'nothing'}</p>
                {a.answers.length > 0 && (
                  <div className="asks answers">
                    <p className="fine"><strong>Answers the readers</strong></p>
                    <ul className="plain">{a.answers.map((point) => <li key={point}>{point}</li>)}</ul>
                  </div>
                )}
                {a.evidence.length > 0 && (
                  <div className="asks">
                    <p className="fine"><strong>Listings asking</strong></p>
                    <ul className="plain">
                      {a.evidence.map((e) => (
                        <li key={e.key}><span className="ask-share">{pct(e.share)}</span> {e.name} <span className="fine">· {e.listings} listing{e.listings === 1 ? '' : 's'}{e.required > 0 ? `, ${e.required} require it` : ''}</span></li>
                      ))}
                    </ul>
                  </div>
                )}
              </li>
            ))}
          </ol>
          <p className="fine">To combine these into target resumes, see which does best and lay one out over time, go to the <a href="#roadmap">Roadmap</a> page.</p>
        </section>
      )}
    </>
  );
}
