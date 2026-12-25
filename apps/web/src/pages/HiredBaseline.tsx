import { useEffect, useState } from 'react';
import type { HiredBaselineState } from '@ffr/contract';
import { api } from '../api.ts';
import { message } from '../util.ts';

/**
 * RR-51: what people who hold the target job had when they started it, as
 * counts across a group of public profiles. The request is the user's click,
 * capped, and charged to their Bright Data account.
 */
export function HiredBaseline({ usedByRival, onState }: { usedByRival: number | null; onState?: (state: HiredBaselineState) => void }) {
  const [state, keep] = useState<HiredBaselineState>();
  const setState = (next: HiredBaselineState) => {
    keep(next);
    onState?.(next);
  };
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string>();
  useEffect(() => {
    api.getHiredBaseline({}).then(setState).catch((err) => setError(message(err)));
  }, []);
  if (!state) return error ? <p className="error" role="alert">{error}</p> : null;
  const { baseline } = state;
  const run = async () => {
    if (!window.confirm(`Ask Bright Data for up to ${state.limit} public profiles of people who hold this job at the ${state.companies} ${state.companies === 1 ? 'company' : 'companies'} in your listings? Each profile returned is charged to your Bright Data account (about 6 cents for ${state.limit}). Only counts are kept; the profiles are discarded.`)) return;
    setError(undefined);
    setBusy(true);
    try {
      setState(await api.runHiredBaseline({}));
    } catch (err) {
      setError(message(err));
    } finally {
      setBusy(false);
    }
  };
  return (
    <div className="choice-panel">
      <h3>People who hold this job {baseline?.stats && <span className="count">{baseline.stats.people}</span>}</h3>
      <p className="fine">
        What people now working as <strong>{state.role}</strong> at the companies in your listings had <strong>when they started</strong>, counted across their public LinkedIn profiles, bought through Bright Data. Anything they gained after starting is left out. Only these counts are kept: no name, link, employer or profile is stored.
      </p>
      {baseline?.stats && (
        <>
          <ul className="hired">
            {state.lines.map((line) => <li key={line}>{line}</li>)}
          </ul>
          <p className="fine">
            From {baseline.stats.people} of {baseline.returned} profiles returned on {baseline.ranAt.slice(0, 10)}; {baseline.stats.dated} gave the month they started, and for the rest earlier jobs are taken from the order the profile lists them.
            {baseline.via === 'about' && <>These people were found by the job title in their profile summary, which favours people who describe their job there. </>}
            A profile shows what someone chose to list, not the resume they sent, and says nothing of people with the same background who were not hired.{' '}
            {usedByRival ? <>The rival below is built from these people.</> : <>Press <strong>Run again</strong> below to build the ideal rival from these people (the rival comparison is charged again, about 8 cents).</>}
          </p>
        </>
      )}
      {baseline && !baseline.stats && (
        <p className="callout warn">
          {baseline.returned === 0 ? 'Bright Data found no one with this job at the companies in your listings.' : `Only a few of the ${baseline.returned} profiles returned showed this job, fewer than the ${state.minPeople} needed to say anything without pointing at a person.`} Nothing is shown, and the rival stays invented from the listings.
        </p>
      )}
      {state.outdated && <p className="callout warn">These counts were made the earlier way, cutting each profile at their latest job with this title. Gather once more to cut at the first time they held it and to count kinds of earlier jobs, time in each, degrees and shared certificates.</p>}
      {state.blocked !== '' ? <p className="fine">{state.blocked}</p> : (
        <button type="button" className="secondary" disabled={busy} onClick={() => void run()}>
          {busy ? 'Asking Bright Data (a minute or two)…' : `Gather up to ${state.limit} profiles (about 6 cents)`}
        </button>
      )}
      {error && <p className="error" role="alert">{error}</p>}
    </div>
  );
}
