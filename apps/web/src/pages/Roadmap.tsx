import { useEffect, useState } from 'react';
import { FocusPicker } from './FocusPicker';
import type { ListingMatches, AdditionField, Competition, Lens, LensReading, ListingScore, Milestone, PlannedAddition, Roadmap, RoadmapStatus, Variant, VariantPreview } from '@ffr/contract';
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
function Match({ score, baseline, additionIds }: { score: ListingScore; baseline?: ListingScore; additionIds?: string[] }) {
  const lift = baseline ? score.passes - baseline.passes : 0;
  const [open, setOpen] = useState(false);
  const [matches, setMatches] = useState<ListingMatches>();
  const [error, setError] = useState<string>();
  const key = (additionIds ?? []).join(',');
  useEffect(() => {
    if (!open || !additionIds) return;
    let live = true;
    api.listingMatches({ additionIds }).then((m) => live && setMatches(m)).catch((err) => live && setError(message(err)));
    return () => { live = false; };
  }, [open, key]);
  const group = (title: string, cls: string, rows: ListingMatches['listings']) => rows.length > 0 && (
    <>
      <h4 className={cls}>{title} <span className="count">{rows.length}</span></h4>
      <ul className="plain match-list">
        {rows.map((l) => (
          <li key={l.listingId}>
            <a href={`#apply/${l.listingId}`}>{l.title}</a> <span className="fine">{l.company}</span>
            <span className="share">{l.after !== l.before && <span className="fine">{pct(l.before)} → </span>}<strong>{pct(l.after)}</strong></span>
          </li>
        ))}
      </ul>
    </>
  );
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
        Strong match on {additionIds ? <button type="button" className="link" aria-expanded={open} onClick={() => setOpen(!open)}><strong>{score.passes} of {score.listings}</strong> listing{score.listings === 1 ? '' : 's'}</button> : <><strong>{score.passes} of {score.listings}</strong> listing{score.listings === 1 ? '' : 's'}</>}{baseline && lift !== 0 ? ` (${lift > 0 ? '+' : '−'}${Math.abs(lift)})` : ''}; with so few listings, read that as somewhere between {pct(score.low)} and {pct(score.high)} of listings like these.
      </p>
      {open && (
        <div className="match-panel">
          {error && <p className="error" role="alert">{error}</p>}
          {!matches && !error && <p className="fine">Working it out…</p>}
          {matches && (
            <>
              <p className="fine">A strong match shows at least {pct(matches.passMark)} of what that listing asks for. Click a listing to open its application page.</p>
              {group('Would become a strong match', 'ok', matches.listings.filter((l) => l.after >= matches.passMark && l.before < matches.passMark))}
              {group(additionIds && additionIds.length > 0 ? 'Already a strong match today' : 'A strong match today', '', matches.listings.filter((l) => l.before >= matches.passMark))}
              {group('Still short', 'muted', matches.listings.filter((l) => l.after < matches.passMark))}
            </>
          )}
        </div>
      )}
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
const exportForMentor = async () => {
  const file = await api.exportForMentor({});
  download(file.fileName, file.markdown);
};

const exportVariant = async (variantId: string) => {
  const file = await api.exportRoadmap({ variantId });
  download(file.fileName, file.markdown);
};

function VariantCard({ variant, rank, roadmap, busy, onChoose, onCustomise, onRemove, onRead }: { variant: Variant; rank: number; roadmap: Roadmap; busy: boolean; onChoose: () => void; onCustomise: () => void; onRemove: () => void; onRead: () => void }) {
  const chosen = roadmap.chosenId === variant.id;
  // Which of the objections no fix answers this variant's additions are aimed at.
  const open = roadmap.standing;
  const aimed = new Set(variant.additions.flatMap((a) => a.answers));
  const answered = open.filter((p) => aimed.has(p));
  const left = open.filter((p) => !aimed.has(p));
  return (
    <li className={`variant ${chosen ? 'chosen' : ''}`}>
      <p className="addition-top">
        <span className="rank">{rank}</span>
        {variant.custom && <span className="badge yours">Yours</span>}
        {variant.byRule && <span className="badge" title="The app put this combination together by rule, to make up the number of variants you asked for.">By rule</span>}
        <span className="effort">{variant.totalHours.toLocaleString()} of {roadmap.budgetHours.toLocaleString()} hours</span>
      </p>
      <h3>{variant.name}</h3>
      <p>{variant.rationale}</p>
      <Match score={variant.score} baseline={roadmap.current.score} additionIds={variant.additions.map((a) => a.id)} />
      <Verdicts readings={variant.readings} baseline={roadmap.current.readings} />
      {open.length > 0 && <p className="fine">Aimed at <strong>{answered.length} of {open.length}</strong> of the readers’ standing objections{left.length > 0 && <>; leaves: {left.join(' · ')}</>}.</p>}
      {variant.readings.length < 2 && <p className="fine noprint"><button type="button" className="link" disabled={busy} onClick={onRead}>Have the two readers read it</button> (2 requests, about 7 cents)</p>}
      <div className="asks">
        <p className="fine"><strong>Adds to your resume</strong></p>
        <ul className="plain">
          {variant.additions.map((a) => (
            <li key={a.id}>
              <span className="planned">Planned</span> {a.line} <span className="fine">· goes under {SECTION[a.field]}, {a.effortHours.toLocaleString()} hours{a.answers.length > 0 && ' · answers a reader'}</span>
              {a.readAs && <><br /><span className="fine"><span className="status invented">Illustrative</span> The readers were shown it finished, as: “{a.readAs}”. The figures are made up for the reading; yours go in when the work is done.</span></>}
            </li>
          ))}
        </ul>
        {variant.readings.length > 0 && (
          <details>
            <summary>What the readers said</summary>
            {variant.readings.map((r) => (
              <div key={r.lens}>
                <p><strong>{LENSES[r.lens]}:</strong> {r.summary}</p>
                {r.reasons.some((x) => x.weighs === 'against') && (
                  <ul className="still">
                    {r.reasons.filter((x) => x.weighs === 'against').map((x, i) => <li key={i}>Still held against it: {x.point}</li>)}
                  </ul>
                )}
              </div>
            ))}
          </details>
        )}
        <div className="row spaced">
          <span>
            <button type="button" className="link" onClick={onCustomise} title="Open this combination in the builder to add or remove things">Change it</button>{' '}
            <button type="button" className="link" onClick={() => void exportVariant(variant.id)}>Download</button>
            {variant.custom && <>{' '}<button type="button" className="link danger" disabled={busy} onClick={onRemove}>Remove</button></>}
          </span>
          <button type="button" className={chosen ? 'secondary' : ''} disabled={busy} onClick={onChoose}>{chosen ? 'Clear choice' : 'Choose this one'}</button>
        </div>
      </div>
    </li>
  );
}

type Sort = 'best' | 'increase' | 'perHour' | 'hours' | 'strong';
const SORTS: Record<Sort, string> = { best: 'Best overall', increase: 'Biggest increase', perHour: 'Most gain per hour', hours: 'Fewest hours', strong: 'Most strong matches' };
const SORTERS: Record<Sort, (a: Variant, b: Variant) => number> = {
  best: () => 0,
  increase: (a, b) => b.coverageLift - a.coverageLift,
  perHour: (a, b) => b.coverageLift / b.totalHours - a.coverageLift / a.totalHours,
  hours: (a, b) => a.totalHours - b.totalHours,
  strong: (a, b) => b.score.passes - a.score.passes || b.coverageLift - a.coverageLift,
};

/**
 * Build your own: tick the additions you would actually do. The score is
 * worked out on this computer as you tick, at no cost. Alternatives to an
 * addition are one request each.
 */
function Builder({ roadmap, picked, setPicked, maxHours, busy, onRoadmap }: { roadmap: Roadmap; picked: string[]; setPicked: (ids: string[]) => void; maxHours: number; busy: boolean; onRoadmap: (roadmap: Roadmap) => void }) {
  const [preview, setPreview] = useState<VariantPreview>();
  const [name, setName] = useState('');
  const [asking, setAsking] = useState('');
  const [lit, setLit] = useState<string>();
  const [hideHave, setHideHave] = useState(true);
  const [note, setNote] = useState<string>();
  const [error, setError] = useState<string>();
  const key = picked.join(',');
  useEffect(() => {
    let live = true;
    api.previewVariant({ additionIds: picked }).then((p) => live && setPreview(p)).catch((err) => live && setError(message(err)));
    return () => { live = false; };
  }, [key, roadmap.pool.length]);

  const [open, setOpen] = useState<string[]>([]);
  const [lead, setLead] = useState<Record<string, string>>({});
  const groupOf = (id: string) => { const a = roadmap.pool.find((x) => x.id === id); return a ? a.alternativeTo ?? a.id : id; };
  // An alternative stands in for what it is an alternative to: ticking one unticks the rest of its group.
  const toggle = (id: string) => setPicked(picked.includes(id) ? picked.filter((x) => x !== id) : [...picked.filter((x) => groupOf(x) !== groupOf(id)), id]);
  const alternatives = async (a: PlannedAddition) => {
    setAsking(a.id);
    setError(undefined);
    setNote(undefined);
    try {
      const { roadmap: next, added, rewritten, reused } = await api.proposeAlternatives({ additionId: a.id });
      const redone = rewritten > 0 ? ` The resume line of ${rewritten} earlier alternative${rewritten === 1 ? ' was' : 's were'} written again to show the work done and counted; a variant that uses one needs reading again.` : '';
      onRoadmap(next);
      if (added > 0) setOpen((o) => (o.includes(a.alternativeTo ?? a.id) ? o : [...o, a.alternativeTo ?? a.id]));
      setNote((added === 0 ? `No further alternatives to “${a.name}” that fit your plan${reused ? ' (this was asked before, so nothing was charged)' : ''}.` : `${added} alternative${added === 1 ? '' : 's'} to “${a.name}” added below it.`) + redone);
    } catch (err) {
      setError(message(err));
    } finally {
      setAsking('');
    }
  };
  const save = async () => {
    setError(undefined);
    setNote(undefined);
    try {
      onRoadmap(await api.saveCustomVariant({ name, additionIds: picked }));
      setNote('Saved as your own variant, in the list above. The readers have not read it yet.');
      setName('');
    } catch (err) {
      setError(message(err));
    }
  };

  // The variant made of exactly what is ticked, if there is one: the readers read that one alone.
  const sameSet = (v: Variant) => v.additions.length === picked.length && v.additions.every((a) => picked.includes(a.id));
  const match = picked.length > 0 ? roadmap.variants.find(sameSet) : undefined;
  const [reading, setReading] = useState('');
  const readIt = async () => {
    setError(undefined);
    setNote(undefined);
    try {
      let variant = match;
      if (!variant) {
        setReading('Saving your variant');
        const next = await api.saveCustomVariant({ name, additionIds: picked });
        onRoadmap(next);
        variant = next.variants.find(sameSet);
        setName('');
      }
      if (!variant) throw new Error('The variant was saved but could not be found. Use “Have the two readers read it” on its card above.');
      for (const lens of BOTH) {
        if (variant.readings.some((r) => r.lens === lens)) continue;
        setReading(`${LENSES[lens]} reading “${variant.name}”`);
        onRoadmap((await api.runRoadmapStep({ step: 'read', variantId: variant.id, lens })).roadmap);
      }
    } catch (err) {
      setError(message(err));
    } finally {
      setReading('');
    }
  };

  const litReq = (preview?.requirements ?? []).find((r) => r.key === lit);
  const originals = roadmap.pool.filter((a) => a.alternativeTo === null);
  const body = (a: PlannedAddition) => (
    <span>
      <strong>{a.name}</strong> <span className="badge">{FIELDS[a.field]}</span> <span className="fine">{a.effortHours.toLocaleString()} hours</span>
      <br />
      <span className="fine">{a.what}</span>
      <br />
      <span className="fine">Answers: {a.evidence.map((e) => `${e.name} (${e.listings} listing${e.listings === 1 ? '' : 's'})`).join(', ')}</span>
    </span>
  );
  // One card per group: the member in use takes the main place, and the rest wait in the group beneath it.
  const group = (root: PlannedAddition) => {
    const members = [root, ...roadmap.pool.filter((x) => x.alternativeTo === root.id)];
    const main = members.find((x) => x.id === lead[root.id]) ?? members.find((x) => picked.includes(x.id)) ?? root;
    const others = members.filter((x) => x.id !== main.id);
    const shown = open.includes(root.id);
    const flip = () => setOpen(shown ? open.filter((x) => x !== root.id) : [...open, root.id]);
    const swap = (x: PlannedAddition) => { setLead({ ...lead, [root.id]: x.id }); setPicked([...picked.filter((p) => groupOf(p) !== root.id), x.id]); };
    return (
      <li key={root.id} className={`pick ${picked.includes(main.id) ? 'on' : ''} ${litReq?.canCover.includes(main.id) ? 'lit' : ''}`}>
        <div className="pick-main">
          <label>
            <input type="checkbox" checked={picked.includes(main.id)} onChange={() => toggle(main.id)} />
            {body(main)}
          </label>
          {others.length > 0
            ? <button type="button" className="link" aria-expanded={shown} onClick={flip}>{shown ? 'Hide' : 'Show'} alternatives ({others.length}) {shown ? '▴' : '▾'}</button>
            : <button type="button" className="link" disabled={busy || asking !== ''} onClick={() => void alternatives(root)}>{asking === root.id ? 'Looking…' : 'Find alternatives'}</button>}
        </div>
        {others.length > 0 && shown && (
          <div className="alt-group">
            <p className="fine"><strong>Instead of “{main.name}”</strong>, you could do one of these. “Use this instead” swaps it into the place above; the one it replaces comes down here.</p>
            <ul className="plain">
              {others.map((x) => (
                <li key={x.id} className={`pick alt ${litReq?.canCover.includes(x.id) ? 'lit' : ''}`}>
                  <div className="pick-main">
                    {body(x)}
                    <button type="button" className="secondary small" onClick={() => swap(x)}>Use this instead</button>
                  </div>
                </li>
              ))}
            </ul>
            <button type="button" className="link" disabled={busy || asking !== ''} onClick={() => void alternatives(root)}>{asking === root.id ? 'Looking…' : 'Find more alternatives (one request)'}</button>
          </div>
        )}
      </li>
    );
  };
  const over = preview !== undefined && preview.totalHours > maxHours;
  const reqs = preview?.requirements ?? [];
  const count = (s: string) => reqs.filter((r) => r.state === s).length;
  const nameOf = (id: string) => roadmap.pool.find((a) => a.id === id)?.name ?? id;
  const STATE = { missing: 'Still missing', covered: 'Covered by your picks', near: 'There, but in other words', have: 'On your resume' } as const;
  return (
    <section className="card" id="builder">
      <h2>Build your own</h2>
      <p className="fine">Tick what you would actually do; untick what you would not. The score updates as you go and costs nothing. “Find alternatives” asks for other ways to answer the same requirements, such as a different certificate (one request, about 3 cents each).</p>
      {roadmap.pool.length === 0 ? (
        <p className="callout">Press “Build again” above to use the builder. This roadmap was made before it existed; answers already stored are not charged again.</p>
      ) : (
        <div className="builder">
          <ul className="plain picks">
            {originals.map((a) => group(a))}
          </ul>
          <div className="builder-side">
            <p className="big"><strong>{(preview?.totalHours ?? 0).toLocaleString()}</strong> of {maxHours.toLocaleString()} hours</p>
            {over && <p className="error">{preview!.fitsBudget ? 'More than the hours you set above.' : `More than the ${roadmap.budgetHours.toLocaleString()} hours your plan allows; untick something or raise your hours on the Plan page.`}</p>}
            {preview && picked.length > 0 ? <Match score={preview.score} baseline={roadmap.current.score} additionIds={picked} /> : <p className="fine">Nothing ticked yet.</p>}
            <label className="field">
              <span>Name it</span>
              <input type="text" value={name} maxLength={80} placeholder="My variant" onChange={(e) => setName(e.target.value)} />
            </label>
            <div className="row spaced">
              <button type="button" className="link" disabled={picked.length === 0} onClick={() => setPicked([])}>Clear</button>
              <button type="button" className="secondary" disabled={busy || reading !== '' || picked.length === 0 || !preview?.fitsBudget || match !== undefined} onClick={() => void save()}>{match ? `Saved as “${match.name}”` : 'Save as my variant'}</button>
            </div>
            {(!match || match.readings.length < 2) && (
              <div className="readit">
                <button type="button" disabled={busy || reading !== '' || picked.length === 0 || (!match && !preview?.fitsBudget)} onClick={() => void readIt()}>
                  {reading ? `${reading}…` : match ? 'Have the two readers read this one' : 'Save it and have the two readers read it'}
                </button>
                <p className="fine">Only this variant is read: 2 requests, about 7 cents, and one more small one the first time if a planned line has no figures yet. They read your resume with your Fix first answers and these additions done.</p>
              </div>
            )}
            {match && match.readings.length > 0 && (
              <div className="readit result">
                <p className="fine"><strong>The readers on “{match.name}”</strong></p>
                <Verdicts readings={match.readings} baseline={roadmap.current.readings} />
                {match.readings.map((r) => (
                  <div key={r.lens}>
                    <p><strong>{LENSES[r.lens]}:</strong> {r.summary}</p>
                    {r.reasons.some((x) => x.weighs === 'against') && (
                      <ul className="still">{r.reasons.filter((x) => x.weighs === 'against').map((x, i) => <li key={i}>Still held against it: {x.point}</li>)}</ul>
                    )}
                  </div>
                ))}
                <p className="fine">Tick or untick additions to try another combination; each new one is read on its own.</p>
              </div>
            )}
            {note && <p className="ok" role="status">{note}</p>}
            {error && <p className="error" role="alert">{error}</p>}
            {reqs.length > 0 && (
              <div className="checklist">
                <h3>What the listings ask for</h3>
                <p className="fine"><span className="chip missing">{count('missing')} missing</span><span className="chip covered">{count('covered')} covered</span><span className="chip near">{count('near')} reword</span><span className="chip have">{count('have')} have</span></p>
                <ul className="plain reqs">
                  {reqs.filter((r) => !hideHave || r.state !== 'have').map((r) => (
                    <li key={r.key} className={`req ${r.state} ${lit === r.key ? 'lit' : ''}`} title={r.state === 'near' ? 'On your resume in other words. No addition needed: reword it to use the listings’ own term.' : STATE[r.state]}>
                      <span className="mark" aria-hidden="true">{r.state === 'have' || r.state === 'covered' ? '✓' : r.state === 'near' ? '≈' : '○'}</span>
                      <span className="what">
                        <strong>{r.name}</strong> <span className="fine">{r.listings} listing{r.listings === 1 ? '' : 's'}{r.state === 'near' ? ' · reword' : ''}</span>
                        {r.by.length > 0 && <><br /><span className="fine">By: {r.by.map(nameOf).join('; ')}{r.by.length > 1 && <strong> (twice: you could drop one)</strong>}</span></>}
                        {r.state === 'missing' && r.canCover.length === 0 && <><br /><span className="fine">Nothing proposed covers this yet</span></>}
                      </span>
                      {(r.state === 'missing' || r.state === 'covered') && r.canCover.length > 0 && <button type="button" className="link" aria-pressed={lit === r.key} onClick={() => setLit(lit === r.key ? undefined : r.key)}>{lit === r.key ? 'Clear' : `Covers (${r.canCover.length})`}</button>}
                    </li>
                  ))}
                </ul>
                <p className="fine"><label><input type="checkbox" checked={hideHave} onChange={(e) => setHideHave(e.target.checked)} /> Hide what is already on your resume</label><br />✓ covered · ○ missing · ≈ there in other words (reword, no addition needed). “Covers” lights up the additions that would answer it.</p>
              </div>
            )}
          </div>
        </div>
      )}
    </section>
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

  const [maxHours, setMaxHours] = useState<number>();
  const [sort, setSort] = useState<Sort>('best');
  const [bothAdvance, setBothAdvance] = useState(false);
  const [without, setWithout] = useState<AdditionField[]>([]);
  const [picked, setPicked] = useState<string[]>([]);
  const setRoadmap = (roadmap: Roadmap) => setStatus((s) => (s ? { ...s, roadmap } : s));

  const read = async (v: Variant) => {
    setError(undefined);
    try {
      for (const lens of BOTH) {
        setDoing(`${LENSES[lens]} reading “${v.name}”`);
        setRoadmap((await api.runRoadmapStep({ step: 'read', variantId: v.id, lens })).roadmap);
      }
    } catch (err) {
      setError(message(err));
    } finally {
      setDoing('');
    }
  };
  const removeOwn = async (v: Variant) => {
    if (!window.confirm(`Remove your variant “${v.name}”?`)) return;
    try {
      setRoadmap(await api.removeCustomVariant({ variantId: v.id }));
    } catch (err) {
      setError(message(err));
    }
  };
  const customise = (v: Variant) => {
    setPicked(v.additions.map((a) => a.id));
    document.getElementById('builder')?.scrollIntoView({ behavior: 'smooth' });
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
  const limit = Math.min(maxHours ?? roadmap?.budgetHours ?? 0, roadmap?.budgetHours ?? 0);
  const fieldsUsed = roadmap ? (Object.keys(FIELDS) as AdditionField[]).filter((f) => roadmap.variants.some((v) => v.additions.some((a) => a.field === f))) : [];
  const shown = roadmap
    ? roadmap.variants
        .filter((v) => v.totalHours <= limit)
        .filter((v) => !bothAdvance || v.readings.filter((r) => r.verdict === 'advance').length === 2)
        .filter((v) => !v.additions.some((a) => without.includes(a.field)))
        .sort(SORTERS[sort])
    : [];

  return (
    <>
      <h1>Roadmap</h1>
      <p>Several target resumes: your resume today plus additions you could go and do, each within your <a href="#plan">plan</a>. See which does best against your listings, then turn one into a plan.</p>

      <section className="card">
        <FocusPicker disabled={busy} onChange={() => void load()} />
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
                <Match score={roadmap.current.score} additionIds={[]} />
              </div>
              <div>
                <Verdicts readings={roadmap.current.readings} />
                {roadmap.current.readings.length < 2 && <p className="fine">Run the readers on the Gaps page at this setting to compare.</p>}
              </div>
            </div>
            {(roadmap.fixes.length > 0 || roadmap.standing.length > 0) && (
              <div className="callout readwith">
                <p><strong>Each variant below is read as your resume would be:</strong> with its planned additions done{roadmap.fixes.length > 0 ? <>, and with your {roadmap.fixes.length} answer{roadmap.fixes.length === 1 ? '' : 's'} to the readers</> : <>. You have answered none of the readers’ objections yet</>}. Change them under <a href="#gaps">Fix first</a> on the Gaps page, then build again.</p>
                {roadmap.fixes.length > 0 && (
                  <ul className="plain">
                    {roadmap.fixes.map((f) => (
                      <li key={f.point}>{f.mode === 'example' && <span className="status invented">Invented example</span>} {f.text} <span className="fine">· answers: {f.point}</span></li>
                    ))}
                  </ul>
                )}
                {roadmap.fixes.some((f) => f.mode === 'example') && <p className="error">Some answers are invented examples. The verdicts below show what such a line would change, not what your resume can honestly claim today.</p>}
                {roadmap.standing.length > 0 && <p className="fine"><strong>Still standing</strong>, for the additions to answer or the readers to hold against every variant: {roadmap.standing.join(' · ')}</p>}
              </div>
            )}
            <p className="fine">
              <strong>Two different measures.</strong> The percentage counts requirements: for each listing read, which of the things it asks for your resume shows (stated counts in full, something close counts half, required ones double, general traits such as “communication” half; standard conditions such as a driving licence are left out). A listing is a “strong match” when at least {pct(roadmap.passMark)} is shown; that mark is a working figure. The two readers instead judge the whole resume as a person would, at the “{COMPETITION[roadmap.competition]}” setting from the Gaps page, so they can advance a resume that shows few of the listed requirements, and turn down one that shows many. Built {when(roadmap.builtAt)}.
            </p>
          </section>

          <section className="card">
            <h2>Variants <span className="count">{shown.length === roadmap.variants.length ? roadmap.variants.length : `${shown.length} of ${roadmap.variants.length}`}</span></h2>
            <p className="fine noprint">
              Want a second opinion? <button type="button" className="link" onClick={() => void exportForMentor()}>Download the top {Math.min(3, roadmap.variants.length)} for a mentor or recruiter (.md)</button>. Every line in it is labelled hypothetical, and it holds no resume or contact details. It is made on this computer; sending it is up to you.
            </p>
            <div className="narrow noprint">
              <label className="field hours">
                <span>Hours I am willing to invest: <strong>{limit.toLocaleString()}</strong> of {roadmap.budgetHours.toLocaleString()} (about {Math.ceil(limit / roadmap.hoursPerWeek)} weeks at {roadmap.hoursPerWeek} a week)</span>
                <input type="range" min={0} max={roadmap.budgetHours} step={5} value={limit} onChange={(e) => setMaxHours(Number(e.target.value))} />
              </label>
              <label className="field">
                <span>Order</span>
                <select value={sort} onChange={(e) => setSort(e.target.value as Sort)}>
                  {(Object.keys(SORTS) as Sort[]).map((s) => <option key={s} value={s}>{SORTS[s]}</option>)}
                </select>
              </label>
              <div className="field checks">
                <span>Show only</span>
                <label><input type="checkbox" checked={bothAdvance} onChange={(e) => setBothAdvance(e.target.checked)} /> Both readers would advance</label>
              </div>
              {fieldsUsed.length > 1 && (
                <div className="field checks">
                  <span>Leave out variants that need a</span>
                  <span className="row">
                    {fieldsUsed.map((f) => (
                      <label key={f}><input type="checkbox" checked={without.includes(f)} onChange={() => setWithout(without.includes(f) ? without.filter((x) => x !== f) : [...without, f])} /> {FIELDS[f]}</label>
                    ))}
                  </span>
                </div>
              )}
            </div>
            <p className="fine">
              {sort === 'best' ? 'Best overall: readers who would advance it, then strong matches, then how much it shows, then fewer hours.' : sort === 'perHour' ? 'Most gain per hour: the increase in what your resume shows, divided by the hours it takes.' : `Ordered by: ${SORTS[sort].toLowerCase()}.`} The dark tick on each bar is your resume today. The hours limit above only narrows this list; to allow more than {roadmap.budgetHours.toLocaleString()} hours, change your <a href="#plan">plan</a> and build again.
              {roadmap.variants.filter((v) => !v.custom).length < ready.variantsWanted && ` You asked for ${ready.variantsWanted}; your additions only allow ${roadmap.variants.filter((v) => !v.custom).length} that honestly differ.`}
            </p>
            {shown.length === 0 && <p className="callout">No variant fits what you have set. Raise the hours or clear a filter, or build your own below.</p>}
            <ol className="variant-cards">
              {shown.map((v, i) => (
                <VariantCard key={v.id} variant={v} rank={i + 1} roadmap={roadmap} busy={busy} onChoose={() => void choose(roadmap.chosenId === v.id ? null : v.id)} onCustomise={() => customise(v)} onRemove={() => void removeOwn(v)} onRead={() => void read(v)} />
              ))}
            </ol>
            <p className="callout" role="status" aria-live="polite" hidden={!busy}>{doing}… This can take a minute.</p>
          </section>

          <Builder roadmap={roadmap} picked={picked} setPicked={setPicked} maxHours={limit} busy={busy} onRoadmap={setRoadmap} />

          {roadmap.plan && <Timeline roadmap={roadmap} onChange={(next) => setStatus((s) => (s ? { ...s, roadmap: next } : s))} />}
        </>
      )}
    </>
  );
}
