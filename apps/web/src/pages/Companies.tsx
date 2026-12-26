import { useEffect, useState } from 'react';
import type { CompanyEntry, CompanyView, PatternReport, VersionRates } from '@ffr/contract';
import type { Go } from '../App.tsx';
import { api } from '../api.ts';
import { message } from '../util.ts';
import { KIND_LABELS } from './Patterns.tsx';

const percent = (share: number) => `${Math.round(share * 100)}%`;
const STAGES: Record<string, string> = { applied: 'No response yet', assessment: 'Assessment', interview: 'Interview', offer: 'Offer' };
const SHOWN = 12;

/** What a set of listings asks for, most asked first. The shares are of the listings that have been read. */
function Asks({ report, empty }: { report: PatternReport; empty: string }) {
  const [all, setAll] = useState(false);
  if (report.sampleSize === 0) return <p className="callout">{report.listings === 0 ? empty : `None of the ${report.listings} listing${report.listings === 1 ? '' : 's'} held ${report.listings === 1 ? 'has' : 'have'} been read yet. Choose “Read listings” on the Patterns page; reading is charged per listing.`}</p>;
  // Conditions of the job (background check, work authorisation and the like) are set aside below: nearly every listing states them.
  const asked = report.patterns.filter((p) => p.kind !== 'knockout');
  const conditions = report.patterns.filter((p) => p.kind === 'knockout');
  const rows = all ? asked : asked.slice(0, SHOWN);
  return (
    <>
      <p className="fine">
        Counted across <strong>{report.sampleSize}</strong> listing{report.sampleSize === 1 ? '' : 's'} read{report.listings > report.sampleSize && <> of {report.listings} held</>}.
        {report.sampleSize < 5 && ' With so few, read this as what those listings say, not as a rule for the company.'}
      </p>
      <table className="data patterns">
        <thead>
          <tr><th scope="col">Requirement</th><th scope="col">Kind</th><th scope="col">Share of the {report.sampleSize}</th><th scope="col" className="num">Required</th><th scope="col" className="num">Preferred</th></tr>
        </thead>
        <tbody>
          {rows.map((p) => (
            <tr key={`${p.kind}|${p.name}`}>
              <th scope="row">{p.name}</th>
              <td className="fine">{KIND_LABELS[p.kind]}</td>
              <td className="bar-cell" aria-hidden="true">
                <span className="track">
                  {p.required > 0 && <span className="seg seg-required" style={{ width: percent(p.requiredShare) }} />}
                  {p.preferred > 0 && <span className="seg seg-preferred" style={{ width: percent(p.preferredShare) }} />}
                </span>
              </td>
              <td className="num">{p.required}</td>
              <td className="num">{p.preferred}</td>
            </tr>
          ))}
        </tbody>
      </table>
      {asked.length === 0 && <p className="fine">These listings state conditions only; nothing else was read from them.</p>}
      {asked.length > SHOWN && <button type="button" className="link" onClick={() => setAll(!all)}>{all ? 'Show fewer' : `Show all ${asked.length}`}</button>}
      {conditions.length > 0 && (
        <details>
          <summary>Conditions of the job ({conditions.length})</summary>
          <ul className="fine">{conditions.map((p) => <li key={p.name}>{p.name} <span className="fine">({p.required + p.preferred} of {report.sampleSize})</span></li>)}</ul>
        </details>
      )}
    </>
  );
}

/** RR-31: response rate per resume version, with the range the count supports. */
export function VersionRatesCard({ rates }: { rates: VersionRates }) {
  return (
    <section className="card">
      <h2>How each resume version has done</h2>
      <p className="fine">Across all your applications. A response is an assessment, an interview or an offer. Applications still waiting count as no response so far, so a version sent recently looks worse than it may turn out.</p>
      {rates.versions.length === 0 ? <p className="callout">No applications are logged yet, so there is nothing to compare.</p> : (
        <table className="data">
          <thead><tr><th scope="col">Resume version</th><th scope="col" className="num">Applications</th><th scope="col" className="num">Responses</th><th scope="col" className="num">Still waiting</th><th scope="col">Response rate</th></tr></thead>
          <tbody>
            {rates.versions.map((v) => (
              <tr key={v.versionId}>
                <th scope="row">{v.versionName}</th>
                <td className="num">{v.applications}</td>
                <td className="num">{v.responses}</td>
                <td className="num">{v.waiting}</td>
                <td>{v.enough ? <><strong>{percent(v.rate)}</strong> <span className="fine">likely between {percent(v.low)} and {percent(v.high)}</span></> : <span className="fine">Not enough data: fewer than {rates.minApplications} applications</span>}</td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
      {rates.versions.filter((v) => v.enough).length > 1 && <p className="fine">Where two ranges overlap, the difference between those versions may be chance.</p>}
    </section>
  );
}

export function CompaniesPage({ go }: { go: Go }) {
  const [companies, setCompanies] = useState<CompanyEntry[]>();
  const [targetRole, setTargetRole] = useState('');
  const [rates, setRates] = useState<VersionRates>();
  const [find, setFind] = useState('');
  const [picked, setPicked] = useState<string>();
  const [role, setRole] = useState('');
  const [view, setView] = useState<CompanyView>();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string>();

  useEffect(() => {
    api.listCompanyInsights({}).then((r) => { setCompanies(r.companies); setTargetRole(r.role); }).catch((err) => setError(message(err)));
    api.getVersionRates({}).then(setRates).catch(() => undefined);
  }, []);
  useEffect(() => {
    if (!picked) return;
    let live = true;
    setError(undefined);
    api.getCompanyInsight({ company: picked, role }).then((v) => live && setView(v)).catch((err) => live && setError(message(err)));
    return () => { live = false; };
  }, [picked, role]);

  const gather = async () => {
    if (!picked || !view) return;
    if (!window.confirm(`Search Bright Data for people who hold “${view.people.role}” at ${view.people.company}? Up to ${view.people.limit} public profiles are bought, each charged to your Bright Data account. Only counts are kept.`)) return;
    setBusy(true);
    setError(undefined);
    try {
      setView(await api.gatherCompanyPeople({ company: picked, role }));
      setCompanies((await api.listCompanyInsights({})).companies);
    } catch (err) {
      setError(message(err));
    } finally {
      setBusy(false);
    }
  };

  if (!companies) return <><h1>Companies</h1>{error && <p className="error" role="alert">{error}</p>}</>;
  const shown = companies.filter((c) => c.name.toLowerCase().includes(find.trim().toLowerCase()));
  const people = view?.people;

  return (
    <>
      <h1>Companies</h1>
      <p className="fine">One company at a time: what it asks for across the listings you hold, who holds your target role there, and what has worked for you there. Everything except the people search is worked out on this computer.</p>

      <div className="company-layout">
        <section className="card company-list">
          <h2>Your companies <span className="count">{companies.length}</span></h2>
          {companies.length === 0 ? <p className="callout">No listings or applications yet. <button type="button" className="link" onClick={() => go('listings')}>Collect some listings</button> first.</p> : (
            <>
              <label className="field"><span>Find a company</span><input type="search" value={find} onChange={(e) => setFind(e.target.value)} /></label>
              <ul className="plain companies">
                {shown.slice(0, 300).map((c) => (
                  <li key={c.key}>
                    <button type="button" className={picked === c.name ? 'company on' : 'company'} aria-pressed={picked === c.name} onClick={() => { setRole(''); setView(undefined); setPicked(c.name); }}>
                      <strong>{c.name}</strong>
                      <span className="fine">{c.listings} listing{c.listings === 1 ? '' : 's'}{c.current < c.listings && (c.current > 0 ? ` (${c.current} for your current role)` : ' (from another search)')}{c.applications > 0 && ` · ${c.applications} applied`}{c.gathered && ' · people gathered'}</span>
                    </button>
                  </li>
                ))}
              </ul>
              {shown.length > 300 && <p className="fine">Showing the first 300; narrow the search to see others.</p>}
            </>
          )}
        </section>

        <div className="company-detail">
          {error && <p className="error" role="alert">{error}</p>}
          {!picked && <section className="card"><p className="callout">Choose a company on the left.</p></section>}
          {picked && !view && !error && <section className="card"><p className="fine">Loading…</p></section>}
          {view && people && (
            <>
              <section className="card">
                <h2>{view.company.name}</h2>
                <label className="field">
                  <span>Narrow to one role there</span>
                  <select value={role} onChange={(e) => setRole(e.target.value)}>
                    <option value="">Every role ({view.asks.listings} listing{view.asks.listings === 1 ? '' : 's'})</option>
                    {view.roles.map((r) => <option key={r.title} value={r.title}>{r.title} ({r.listings})</option>)}
                  </select>
                </label>
              </section>

              <section className="card">
                <h2>What {view.company.name} asks for</h2>
                <Asks report={view.asks} empty="You hold no listings for this company, only applications." />
              </section>

              {view.roleAsks && (
                <section className="card">
                  <h2>What “{view.role}” asks for there</h2>
                  <Asks report={view.roleAsks} empty="No listing for this role is held." />
                </section>
              )}

              <section className="card">
                <h2>Who holds “{people.role || 'your target role'}” at {view.company.name}</h2>
                <p className="fine">
                  On your click, one search of public LinkedIn profiles through Bright Data: people in the US now at this company with your target title in their history. At most {people.limit} profiles are bought, each charged to your Bright Data account.
                  They are cut off at the day they got the job, reduced to counts on this computer and discarded: no name, link or date is kept, and fewer than {people.minPeople} people shows nothing.
                </p>
                {people.baseline && (people.baseline.stats ? (
                  <>
                    <p><strong>{people.baseline.stats.people} people</strong> who hold or held the job there, gathered {people.baseline.ranAt.slice(0, 10)}. What they had when they started:</p>
                    <ul>{people.lines.map((line) => <li key={line}>{line}</li>)}</ul>
                    <p>To build the rival from these people, open <button type="button" className="link" onClick={() => go('gaps')}>Gaps</button>, choose “People who hold this job at one company” above Run, and pick {view.company.name}.</p>
                  </>
                ) : (
                  <p className="callout">The search on {people.baseline.ranAt.slice(0, 10)} returned {people.baseline.returned} profile{people.baseline.returned === 1 ? '' : 's'}; fewer than {people.minPeople} showed the job, so nothing is shown. The counts across all your companies, on the Gaps page, are the better guide here.</p>
                ))}
                <div className="row spaced">
                  <button type="button" disabled={busy || people.blocked !== ''} onClick={() => void gather()}>{busy ? 'Searching…' : `Gather up to ${people.limit} profiles`}</button>
                  {people.blocked && <span className="fine">{people.blocked}</span>}
                </div>
              </section>

              <section className="card">
                <h2>What has worked for you there</h2>
                {view.applications.total === 0 ? (
                  <p className="callout">You have logged no applications to {view.company.name}{view.role && <> for “{view.role}”</>}, so there is no resume to show here yet.</p>
                ) : (
                  <>
                    <p><strong>{view.applications.responded}</strong> of your {view.applications.total} application{view.applications.total === 1 ? '' : 's'} there drew a response.</p>
                    {view.worked.length === 0 ? <p className="callout">None has reached an assessment, interview or offer yet, so no resume version can be called proven here.</p> : (
                      <table className="data">
                        <thead><tr><th scope="col">Resume version that drew a response</th><th scope="col" className="num">Applications</th><th scope="col">Furthest</th><th scope="col" className="num">Interviews</th><th scope="col" className="num">Offers</th></tr></thead>
                        <tbody>{view.worked.map((w) => <tr key={w.versionId}><th scope="row">{w.versionName}</th><td className="num">{w.applications}</td><td>{STAGES[w.furthest]}</td><td className="num">{w.reached.interview}</td><td className="num">{w.reached.offer}</td></tr>)}</tbody>
                      </table>
                    )}
                    <details>
                      <summary>Every application there ({view.applications.total})</summary>
                      <table className="data">
                        <thead><tr><th scope="col">Position</th><th scope="col">Applied</th><th scope="col">Resume version</th><th scope="col">Furthest</th></tr></thead>
                        <tbody>{view.applications.uses.map((u) => <tr key={u.applicationId}><th scope="row">{u.position}</th><td>{u.appliedOn}</td><td>{u.versionName}</td><td>{STAGES[u.furthest] ?? u.furthest}</td></tr>)}</tbody>
                      </table>
                    </details>
                  </>
                )}
              </section>
            </>
          )}
          {rates && <VersionRatesCard rates={rates} />}
          {targetRole === '' && <p className="fine">Set a target role to search for people who hold it.</p>}
        </div>
      </div>
    </>
  );
}
