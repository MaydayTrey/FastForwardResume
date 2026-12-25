import { useEffect, useRef, useState } from 'react';
import type { ExtractionStatus, PatternReport, RequirementKind } from '@ffr/contract';
import type { Go } from '../App.tsx';
import { api } from '../api.ts';
import { message } from '../util.ts';

export const KIND_LABELS: Record<RequirementKind, string> = {
  skill: 'Skills',
  education: 'Education',
  experience: 'Experience',
  certification: 'Certifications',
  project: 'Project signals',
  knockout: 'Knockout conditions',
};
const KIND_NOTES: Partial<Record<RequirementKind, string>> = {
  knockout: 'Conditions that reject an application outright, whatever else is on the resume.',
  project: 'Evidence of work outside a job: a portfolio, a GitHub profile, coursework or research.',
};
const KINDS: RequirementKind[] = ['skill', 'education', 'experience', 'certification', 'project', 'knockout'];
const SHOWN = 12;
const percent = (share: number) => `${Math.round(share * 100)}%`;
const plural = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`;

interface Progress {
  done: number;
  total: number;
  failed: { title: string; reason: string }[];
}

/** RR-11 and RR-12: read listings into requirements, then show what recurs. */
export function PatternsPage({ go }: { go: Go }) {
  const [status, setStatus] = useState<ExtractionStatus>();
  const [report, setReport] = useState<PatternReport>();
  const [title, setTitle] = useState('');
  const [progress, setProgress] = useState<Progress>();
  const [running, setRunning] = useState(false);
  const [error, setError] = useState<{ text: string; code?: string }>();
  const [expanded, setExpanded] = useState<Set<RequirementKind>>(new Set());
  const stop = useRef(false);

  const [role, setRole] = useState('');
  const loadStatus = () => Promise.all([api.getExtractionStatus({}).then(setStatus), api.getTarget({}).then((t) => setRole(t.target?.title ?? ''))]);
  useEffect(() => {
    loadStatus().catch((err) => setError({ text: message(err) }));
  }, []);
  useEffect(() => {
    let current = true;
    const timer = setTimeout(() => {
      api
        .getPatternReport({ title: title.trim() })
        .then((r) => current && setReport(r))
        .catch((err) => current && setError({ text: message(err) }));
    }, 200);
    return () => {
      current = false;
      clearTimeout(timer);
    };
  }, [title, status?.extracted]);

  const read = async () => {
    if (!status) return;
    setError(undefined);
    setRunning(true);
    stop.current = false;
    const state: Progress = { done: 0, total: status.pending, failed: [] };
    const skip: string[] = [];
    setProgress({ ...state });
    try {
      for (;;) {
        const batch = await api.extractRequirements({ limit: 3, skip });
        state.done += batch.done;
        for (const f of batch.failed) {
          skip.push(f.listingId);
          state.failed.push({ title: f.title, reason: f.reason });
        }
        setProgress({ ...state, failed: [...state.failed] });
        await loadStatus();
        if (batch.remaining === 0 || stop.current) break;
      }
    } catch (err) {
      setError({ text: message(err), code: (err as { code?: string }).code });
      await loadStatus().catch(() => undefined);
    } finally {
      setRunning(false);
    }
  };

  if (!status) return <><h1>Patterns</h1>{error && <p className="error" role="alert">{error.text}</p>}</>;

  const usd = status.estimate.usd;
  const needsSetup = error?.code === 'api_key_missing' || error?.code === 'api_key_rejected' || error?.code === 'notice_not_acknowledged';

  return (
    <>
      <h1>Patterns</h1>
      <p className="fine">What employers ask for, counted across the listings {role !== '' ? <>collected for your target role, <strong>{role}</strong>. Listings collected for another role are not counted.</> : 'you hold.'}</p>

      <section className="card">
        <h2>Read the listings</h2>
        {status.listings === 0 ? (
          <>
            <p>You have no listings yet. Collect or add some first.</p>
            <button type="button" onClick={() => go('listings')}>Go to Listings</button>
          </>
        ) : (
          <>
            <p>
              You hold {plural(status.listings, 'listing', 'listings')}{role !== '' && <> for {role}</>}. <strong>{status.extracted}</strong> {status.extracted === 1 ? 'has' : 'have'} been read into requirements
              {status.pending > 0 && <>, <strong>{status.pending}</strong> {status.pending === 1 ? 'is' : 'are'} waiting</>}
              {status.tooShort > 0 && <>, and {status.tooShort} {status.tooShort === 1 ? 'has' : 'have'} too little text to read</>}.
            </p>
            {status.pending > 0 && (
              <div className="row spaced">
                <p className="fine">
                  Reading sends each listing's title and text to the model ({status.estimate.model}), once. Nothing about you is sent.{' '}
                  {usd !== null
                    ? <>Estimated cost for these {status.pending}: <strong>about ${usd < 0.01 ? '0.01' : usd.toFixed(2)}</strong>, billed to your API key.</>
                    : <>The cost cannot be estimated for this model.</>}
                </p>
                {running ? (
                  <button type="button" className="secondary" onClick={() => { stop.current = true; }}>Stop after this batch</button>
                ) : (
                  <button type="button" onClick={() => void read()}>Read {plural(status.pending, 'listing', 'listings')}</button>
                )}
              </div>
            )}
            {progress && (
              <div role="status">
                <progress max={Math.max(1, progress.total)} value={progress.done + progress.failed.length} aria-label="Listings read" />
                <p className="fine">
                  {running ? 'Reading… ' : ''}{progress.done} of {progress.total} read{progress.failed.length > 0 && `, ${progress.failed.length} could not be read`}.
                </p>
                {progress.failed.length > 0 && (
                  <ul className="fine">
                    {progress.failed.slice(0, 10).map((f, i) => <li key={i}>{f.title}: {f.reason}</li>)}
                  </ul>
                )}
              </div>
            )}
          </>
        )}
        {error && (
          <p className="error" role="alert">
            {error.text} {needsSetup && <button type="button" className="link" onClick={() => go('setup')}>Go to Setup</button>}
          </p>
        )}
      </section>

      {report && (status.extracted > 0 || report.sampleSize > 0) && (
        <section className="card">
          <h2>What the listings ask for</h2>
          <div className="row spaced">
            <label className="field grow">
              <span>Only listings whose title contains</span>
              <input type="text" maxLength={160} placeholder="All titles" value={title} onChange={(e) => setTitle(e.target.value)} />
            </label>
            <ul className="legend" aria-label="Key">
              <li><span className="swatch swatch-required" aria-hidden="true" />Required</li>
              <li><span className="swatch swatch-preferred" aria-hidden="true" />Preferred</li>
            </ul>
          </div>
          <p role="status">
            <strong>Sample: {plural(report.sampleSize, 'listing', 'listings')}</strong>
            {report.listings > report.sampleSize && <span className="fine"> of {report.listings} held; the rest have not been read.</span>}
            {report.sampleSize > 0 && report.sampleSize < 10 && <span className="fine"> This is a small sample: treat the shares as a first impression, not a rule.</span>}
          </p>

          {report.sampleSize === 0 && <p className="callout">No listings that have been read match this filter.</p>}

          {report.sampleSize > 0 && report.experience.stated > 0 && (
            <p>
              Minimum experience is stated in {report.experience.stated} of {report.sampleSize}:{' '}
              {report.experience.byYears.map((y, i) => (
                <span key={y.years}>{i > 0 && ', '}<strong>{y.listings}</strong> ask for {y.years === 0 ? 'none' : plural(y.years, 'year', 'years')}</span>
              ))}
              .
            </p>
          )}

          {report.sampleSize > 0 &&
            KINDS.map((kind) => {
              const rows = report.patterns.filter((p) => p.kind === kind);
              if (rows.length === 0) return null;
              const all = expanded.has(kind);
              return (
                <div key={kind} className="pattern-group">
                  <h3>{KIND_LABELS[kind]} <span className="count">{rows.length}</span></h3>
                  {KIND_NOTES[kind] && <p className="fine">{KIND_NOTES[kind]}</p>}
                  <table className="data patterns">
                    <thead>
                      <tr>
                        <th scope="col">Requirement</th>
                        <th scope="col">Share of the {report.sampleSize}</th>
                        <th scope="col" className="num">Required</th>
                        <th scope="col" className="num">Preferred</th>
                      </tr>
                    </thead>
                    <tbody>
                      {(all ? rows : rows.slice(0, SHOWN)).map((p) => (
                        <tr key={p.name} title={`${p.name}: required by ${p.required} and preferred by ${p.preferred} of ${report.sampleSize} listings`}>
                          <th scope="row">{p.name}</th>
                          <td className="bar-cell" aria-hidden="true">
                            <span className="track">
                              {p.required > 0 && <span className="seg seg-required" style={{ width: percent(p.requiredShare) }} />}
                              {p.preferred > 0 && <span className="seg seg-preferred" style={{ width: percent(p.preferredShare) }} />}
                            </span>
                          </td>
                          <td className="num">{percent(p.requiredShare)} <span className="fine">({p.required})</span></td>
                          <td className="num">{percent(p.preferredShare)} <span className="fine">({p.preferred})</span></td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                  {rows.length > SHOWN && (
                    <button
                      type="button"
                      className="link"
                      aria-expanded={all}
                      onClick={() => setExpanded((s) => { const next = new Set(s); if (all) next.delete(kind); else next.add(kind); return next; })}
                    >
                      {all ? 'Show fewer' : `Show all ${rows.length}`}
                    </button>
                  )}
                </div>
              );
            })}
        </section>
      )}
    </>
  );
}
