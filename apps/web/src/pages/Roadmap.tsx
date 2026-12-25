import { useEffect, useState } from 'react';
import type { AdditionField, Competition, Lens, LensReading, ListingScore, Milestone, Roadmap, RoadmapStatus, Variant } from '@ffr/contract';
import { api } from '../api.ts';
import { message, when } from '../util.ts';

/** RR-21, RR-22, RR-23: target resumes built from the proposed additions, scored, and one laid out as a plan. */

const FIELDS: Record<AdditionField, string> = { skill: 'Skill', certification: 'Certification', bachelors: 'Bachelor’s degree', masters: 'Master’s degree', project: 'Project', work_experience: 'Work experience' };
const SECTION: Record<AdditionField, string> = { skill: 'Skills', certification: 'Certifications', bachelors: 'Education', masters: 'Education', project: 'Projects', work_experience: 'Experience' };
const LENSES: Record<Lens, string> = { recruiter: 'Recruiter', hiring_manager: 'Hiring manager' };
const BOTH: Lens[] = ['recruiter', 'hiring_manager'];
const COMPETITION: Record<Competition, string> = { few: 'Few applicants (under 25)', typical: 'Typical (25 to 100 applicants)', high: 'Highly competitive (100+ applicants)' };
const pct = (share: number) => `${Math.round(share * 100)}%`;
const points = (lift: number) => `${lift > 0 ? '+' : lift < 0 ? '−' : ''}${Math.abs(Math.round(lift * 100))} points`;
const day = (date: string) => new Date(`${date}T00:00:00`).toLocaleDateString(undefined, { month: 'short', day: 'numeric', year: 'numeric' });

/** How much of what the listings ask for a resume shows, on one 0 to 100% track. The dark tick is the resume today. */
function Match({ score, baseline }: { score: ListingScore; baseline?: ListingScore }) {
  const lift = baseline ? score.passes - baseline.passes : 0;
  return (
    <div className="passrate">
      <p className="big">
        Shows <strong>{pct(score.coverage)}</strong> of what your listings ask for{baseline && <> <span className={score.coverage > baseline.coverage ? 'ok' : 'fine'}>({points(score.coverage - baseline.coverage)})</span></>}
      </p>
      <div className="track">
        <span className="fill" style={{ width: pct(score.coverage) }} />
        {baseline && <span className="tick" style={{ left: pct(baseline.coverage) }} title={`Your resume today: ${pct(baseline.coverage)}`} />}
      </div>
      <p className="fine">
        Strong match on <strong>{score.passes} of {score.listings}</strong> listings{baseline && lift !== 0 ? ` (${lift > 0 ? '+' : '−'}${Math.abs(lift)})` : ''}; with so few listings, read that as somewhere between {pct(score.low)} and {pct(score.high)} of listings like these.
      </p>
    </div>
  );
}

function Verdicts({ readings, baseline }: { readings: LensReading[]; baseline?: LensReading[] }) {
  return (
    <ul className="plain verdicts">
      {BOTH.map((lens) => {
        const reading = readings.find((r) => r.lens === lens);
        const before = baseline?.find((r) => r.lens === lens);
        const flipped = reading && before && reading.verdict !== before.verdict;
        return (
          <li key={lens}>
            <span>{LENSES[lens]}</span>
            {reading ? <span className={`status verdict-${reading.verdict}`}>{reading.verdict === 'advance' ? 'Advance' : 'Reject'}</span> : <span className="fine">not read</span>}
            {flipped && <span className="fine">{reading.verdict === 'advance' ? 'was reject' : 'was advance'}</span>}
          </li>
        );
      })}
    </ul>
  );
}

/** Saves text as a file from the browser; nothing is sent anywhere. */
function download(fileName: string, text: string) {
  const url = URL.createObjectURL(new Blob([text], { type: 'text/markdown;charset=utf-8' }));
  const a = document.createElement('a');
  a.href = url;
  a.download = fileName;
  a.click();
  URL.revokeObjectURL(url);
}
const exportVariant = async (variantId: string) => {
  const file = await api.exportRoadmap({ variantId });
  download(file.fileName, file.markdown);
};

function VariantCard({ variant, rank, roadmap, busy, onChoose }: { variant: Variant; rank: number; roadmap: Roadmap; busy: boolean; onChoose: () => void }) {
  const chosen = roadmap.chosenId === variant.id;
  return (
    <li className={`variant ${chosen ? 'chosen' : ''}`}>
      <p className="addition-top">
        <span className="rank">{rank}</span>
        {variant.byRule && <span className="badge" title="The app put this combination together by rule, to make up the number of variants you asked for.">By rule</span>}
        <span className="effort">{variant.totalHours.toLocaleString()} of {roadmap.budgetHours.toLocaleString()} hours</span>
      </p>
      <h3>{variant.name}</h3>
      <p>{variant.rationale}</p>
      <Match score={variant.score} baseline={roadmap.current.score} />
      <Verdicts readings={variant.readings} baseline={roadmap.current.readings} />
      <div className="asks">
        <p className="fine"><strong>Adds to your resume</strong></p>
        <ul className="plain">
          {variant.additions.map((a) => (
            <li key={a.id}>
              <span className="planned">Planned</span> {a.line} <span className="fine">· goes under {SECTION[a.field]}, {a.effortHours.toLocaleString()} hours</span>
            </li>
          ))}
        </ul>
        {variant.readings.length > 0 && (
          <details>
            <summary>What the readers said</summary>
            {variant.readings.map((r) => (
              <p key={r.lens}><strong>{LENSES[r.lens]}:</strong> {r.summary}</p>
            ))}
          </details>
        )}
        <div className="row spaced">
          <button type="button" className="link" onClick={() => void exportVariant(variant.id)}>Download (.md)</button>
          <button type="button" className={chosen ? 'secondary' : ''} disabled={busy} onClick={onChoose}>{chosen ? 'Clear choice' : 'Choose this one'}</button>
        </div>
      </div>
    </li>
  );
}

/** RR-24: one milestone, with the line it adds. Recording it as done makes a real resume version. */
function MilestoneItem({ m, onDone }: { m: Milestone; onDone: (roadmap: Roadmap, versionName: string) => void }) {
  const [line, setLine] = useState(m.line);
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string>();
  const record = async () => {
    setBusy(true);
    setError(undefined);
    try {
      const { roadmap, version } = await api.completeMilestone({ additionId: m.additionId, line });
      onDone(roadmap, version.name);
    } catch (err) {
      setError(message(err));
    } finally {
      setBusy(false);
    }
  };
  const done = m.completedAt !== null;
  return (
    <li className={done ? 'done' : ''}>
      <h3>{m.name} <span className="badge">{FIELDS[m.field]}</span> {done ? <span className="status verdict-advance">Done</span> : <span className="planned">Planned</span>}</h3>
      <p className="fine">{m.startWeek === m.endWeek ? `Week ${m.startWeek}` : `Weeks ${m.startWeek} to ${m.endWeek}`} · {day(m.startDate)} to {day(m.endDate)} · {m.hours.toLocaleString()} hours</p>
      <p>{m.what}</p>
      {m.prerequisites.length > 0 && <p className="fine"><strong>Needs first:</strong> {m.prerequisites.join('; ')}</p>}
      {done ? (
        <p className="fine"><strong>On your resume since {when(m.completedAt!)}:</strong> {m.resumeLine}. Kept as a resume version; see the <a href="#resume">Resume</a> page.</p>
      ) : !open ? (
        <p className="fine noprint"><strong>Then your resume gains:</strong> {m.line} <button type="button" className="link" onClick={() => setOpen(true)}>I have done this</button></p>
      ) : (
        <div className="callout noprint">
          <label className="field">
            <span>The line as it should now read on your resume. Make it true: what you actually did, with real names and dates.</span>
            <input type="text" value={line} maxLength={240} onChange={(e) => setLine(e.target.value)} />
          </label>
          <div className="row spaced">
            <span className="fine">This saves a new resume version with the line under {SECTION[m.field]}. Your uploaded resume is not changed.</span>
            <span>
              <button type="button" className="secondary" disabled={busy} onClick={() => setOpen(false)}>Cancel</button>{' '}
              <button type="button" disabled={busy || line.trim().length < 2} onClick={() => void record()}>Record as done</button>
            </span>
          </div>
          {error && <p className="error" role="alert">{error}</p>}
        </div>
      )}
    </li>
  );
}

function Timeline({ roadmap, onChange }: { roadmap: Roadmap; onChange: (roadmap: Roadmap) => void }) {
  const [saved, setSaved] = useState<string>();
  const doneCount = roadmap.plan!.milestones.filter((m) => m.completedAt).length;
  const plan = roadmap.plan!;
  const variant = roadmap.variants.find((v) => v.id === roadmap.chosenId);
  const span = Math.max(plan.weeks, roadmap.weeks);
  return (
    <section className="card printable">
      <h2>Your plan: {variant?.name} <span className="count">{doneCount} of {roadmap.plan!.milestones.length} done</span></h2>
      <p>
        {plan.milestones.length} milestone{plan.milestones.length === 1 ? '' : 's'} over <strong>{plan.weeks} weeks</strong> at {roadmap.hoursPerWeek} hours a week, from {day(plan.startDate)} to {day(plan.endDate)}.
        {plan.fitsTimeframe ? ` Your timeframe is ${roadmap.weeks} weeks, so ${roadmap.weeks - plan.weeks} are spare.` : ''}
      </p>
      {!plan.fitsTimeframe && <p className="error">This runs past your {roadmap.weeks}-week timeframe, because each step is rounded up to whole weeks. Raise your hours a week on the Plan page or choose a smaller variant.</p>}
      <div className="timeline" role="img" aria-label={`Timeline of ${plan.milestones.length} milestones over ${plan.weeks} weeks`}>
        {plan.milestones.map((m, i) => (
          <div className="timeline-row" key={m.additionId}>
            <span className="timeline-name">{i + 1}. {m.name}</span>
            <div className="timeline-track">
              <span className={`timeline-bar ${m.completedAt ? 'done' : ''}`} style={{ left: `${((m.startWeek - 1) / span) * 100}%`, width: `${((m.endWeek - m.startWeek + 1) / span) * 100}%` }} title={`Weeks ${m.startWeek} to ${m.endWeek}`} />
              {!plan.fitsTimeframe && <span className="timeline-limit" style={{ left: `${(roadmap.weeks / span) * 100}%` }} />}
            </div>
          </div>
        ))}
        <div className="timeline-row axis"><span className="timeline-name" /><div className="timeline-track"><span>{day(plan.startDate)}</span><span>week {span}</span></div></div>
      </div>
      <ol className="milestones">
        {plan.milestones.map((m) => (
          <MilestoneItem key={m.additionId + (m.completedAt ?? '')} m={m} onDone={(next, name) => { onChange(next); setSaved(name); }} />
        ))}
      </ol>
      {saved && <p className="ok" role="status">Saved as the resume version “{saved}”. You can attach it to applications and edit it on the Resume page.</p>}
      <div className="row spaced noprint">
        <span className="fine">A line stays marked as planned until you record it as done. Chosen {when(plan.chosenAt)}.</span>
        <span>
          {variant && <button type="button" className="secondary" onClick={() => void exportVariant(variant.id)}>Download plan (.md)</button>}{' '}
          <button type="button" className="secondary" onClick={() => window.print()}>Print or save as PDF</button>
        </span>
      </div>
    </section>
  );
}

export function RoadmapPage({ keyConfigured }: { keyConfigured: boolean | undefined }) {
  const [status, setStatus] = useState<RoadmapStatus>();
  const [error, setError] = useState<string>();
  const [doing, setDoing] = useState('');
  const [outcome, setOutcome] = useState<string>();

  const load = async () => {
    try {
      setStatus(await api.getRoadmap({}));
    } catch (err) {
      setError(message(err));
    }
  };
  useEffect(() => void load(), []);

  const build = async () => {
    setError(undefined);
    setOutcome(undefined);
    let sent = 0;
    let kept = 0;
    try {
      setDoing('Combining your additions into variants');
      const first = await api.runRoadmapStep({ step: 'variants' });
      first.reused ? kept++ : sent++;
      setStatus((s) => (s ? { ...s, roadmap: first.roadmap, stale: false } : s));
      const todo = first.roadmap.variants.flatMap((v) => BOTH.map((lens) => ({ v, lens })));
      for (const [i, { v, lens }] of todo.entries()) {
        setDoing(`${LENSES[lens]} reading “${v.name}” (${i + 1} of ${todo.length})`);
        const { roadmap, reused } = await api.runRoadmapStep({ step: 'read', variantId: v.id, lens });
        reused ? kept++ : sent++;
        setStatus((s) => (s ? { ...s, roadmap } : s));
      }
      setOutcome(sent === 0 ? 'Nothing was sent or charged: every answer for these inputs was already stored.' : `Done. ${sent} request${sent === 1 ? '' : 's'} sent${kept > 0 ? `; ${kept} reused from before at no cost` : ''}.`);
    } catch (err) {
      setError(message(err));
    } finally {
      setDoing('');
      void load();
    }
  };

  const choose = async (variantId: string | null) => {
    setError(undefined);
    try {
      const roadmap = await api.chooseVariant({ variantId });
      setStatus((s) => (s ? { ...s, roadmap } : s));
    } catch (err) {
      setError(message(err));
    }
  };

  if (!status) {
    return (
      <>
        <h1>Roadmap</h1>
        {error ? <p className="error" role="alert">{error}</p> : <p className="fine">Loading…</p>}
      </>
    );
  }

  const { ready, estimate } = status;
  const roadmap = status.stale ? null : status.roadmap;
  const blockers = [
    (!ready.matchRun || ready.additions === 0) && (
      <>
        {ready.matchRun ? 'None of the additions proposed fit the switches and hours of your plan. ' : ''}Run the analysis on the <a href="#gaps">Gaps</a> page: the roadmap is built from the additions it proposes{ready.matchRun ? ', or loosen your plan on the Plan page' : ''}.
      </>
    ),
    keyConfigured === false && <>Add your API key in <a href="#setup">Setup</a>.</>,
  ].filter(Boolean);
  const over = estimate.usd !== null && estimate.usd > estimate.capUsd;
  const busy = doing !== '';

  return (
    <>
      <h1>Roadmap</h1>
      <p>Several target resumes: your resume today plus additions you could go and do, each within your <a href="#plan">plan</a>. See which does best against your listings, then turn one into a plan.</p>

      <section className="card">
        <h2>{roadmap ? 'Build again' : 'Build the roadmap'}</h2>
        {blockers.length > 0 ? (
          <div className="callout">
            <strong>Before this can run:</strong>
            <ul>{blockers.map((b, i) => <li key={i}>{b}</li>)}</ul>
          </div>
        ) : (
          <>
            <p>
              Up to <strong>{ready.variantsWanted} variants</strong> from your <strong>{ready.additions} addition{ready.additions === 1 ? '' : 's'}</strong>, scored against <strong>{ready.listingsRead} listing{ready.listingsRead === 1 ? '' : 's'}</strong>.
              One request combines the additions; the recruiter and the hiring manager then read each variant.
            </p>
            <p className="fine">
              {estimate.usd === null ? `Up to ${estimate.requests} requests to ${estimate.model}; no price is known for that model.` : `Up to ${estimate.requests} requests to ${estimate.model}, about $${estimate.usd.toFixed(2)} at most. A run estimated above $${estimate.capUsd} is refused.`}{' '}
              Scoring against the listings is done on this computer and costs nothing. The readers use the setting chosen on the Gaps page.
            </p>
            {over && <p className="error">This is above the ${estimate.capUsd} limit. Ask for fewer variants on the Plan page.</p>}
            {status.stale && <p className="callout">Your resume, additions or plan changed since the last roadmap was built, so it is no longer shown. Build it again.</p>}
            <div className="row spaced">
              <p className="callout" role="status" aria-live="polite" hidden={!busy}>{doing}… This can take a minute.</p>
              <button type="button" disabled={busy || over} onClick={() => void build()}>{roadmap ? 'Build again' : 'Build roadmap'}</button>
            </div>
            {outcome && !busy && <p className="callout" role="status">{outcome}</p>}
          </>
        )}
        {error && <p className="error" role="alert">{error}</p>}
      </section>

      {roadmap && (
        <>
          <section className="card">
            <h2>Where you stand today</h2>
            <div className="today">
              <div>
                <Match score={roadmap.current.score} />
              </div>
              <div>
                <Verdicts readings={roadmap.current.readings} />
                {roadmap.current.readings.length < 2 && <p className="fine">Run the readers on the Gaps page at this setting to compare.</p>}
              </div>
            </div>
            <p className="fine">
              <strong>Two different measures.</strong> The percentage counts requirements: for each listing read, which of the things it asks for your resume shows (stated counts in full, something close counts half, required ones double, general traits such as “communication” half; standard conditions such as a driving licence are left out). A listing is a “strong match” when at least {pct(roadmap.passMark)} is shown; that mark is a working figure. The two readers instead judge the whole resume as a person would, at the “{COMPETITION[roadmap.competition]}” setting from the Gaps page, so they can advance a resume that shows few of the listed requirements, and turn down one that shows many. Built {when(roadmap.builtAt)}.
            </p>
          </section>

          <section className="card">
            <h2>Variants <span className="count">{roadmap.variants.length}</span></h2>
            <p className="fine">
              Best first: readers who would advance it, then strong matches, then how much it shows, then fewer hours. The dark tick on each bar is your resume today.
              {roadmap.variants.length < ready.variantsWanted && ` You asked for ${ready.variantsWanted}; your additions only allow ${roadmap.variants.length} that honestly differ.`}
            </p>
            <ol className="variant-cards">
              {roadmap.variants.map((v, i) => (
                <VariantCard key={v.id} variant={v} rank={i + 1} roadmap={roadmap} busy={busy} onChoose={() => void choose(roadmap.chosenId === v.id ? null : v.id)} />
              ))}
            </ol>
          </section>

          {roadmap.plan && <Timeline roadmap={roadmap} onChange={(next) => setStatus((s) => (s ? { ...s, roadmap: next } : s))} />}
        </>
      )}
    </>
  );
}
