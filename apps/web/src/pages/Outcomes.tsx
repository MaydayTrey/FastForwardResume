import { useEffect, useMemo, useState } from 'react';
import type { FormEvent } from 'react';
import type { Application, CompanySummary, OutcomeFilter, OutcomeNode, OutcomeTree as Tree, ProvenResumes, ResumeVersion } from '@ffr/contract';
import type { Go } from '../App.tsx';
import { api } from '../api.ts';
import { day, message } from '../util.ts';
import { OutcomeTree } from './OutcomeTree.tsx';
import { FURTHEST_LABELS, OUTCOME_LABELS, STAGE_LABELS } from './trackerLabels.ts';

const ANY: OutcomeFilter = { resumeVersionId: null, companyId: null, title: '', from: null, to: null };
const isFiltered = (f: OutcomeFilter) => f.resumeVersionId !== null || f.companyId !== null || f.title.trim() !== '' || f.from !== null || f.to !== null;
const findNode = (node: OutcomeNode, id: string): OutcomeNode | undefined => (node.id === id ? node : node.children.map((c) => findNode(c, id)).find(Boolean));
const plural = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`;

/** RR-37: search by company or position for the resumes that got furthest. */
function ProvenResumesCard() {
  const [query, setQuery] = useState('');
  const [result, setResult] = useState<ProvenResumes>();
  const [open, setOpen] = useState<string>();
  const [error, setError] = useState<string>();

  const search = (q: string) =>
    api
      .findProvenResumes({ query: q })
      .then((r) => {
        setResult(r);
        setError(undefined);
      })
      .catch((err) => setError(message(err)));
  useEffect(() => void search(''), []);

  const submit = (event: FormEvent) => {
    event.preventDefault();
    void search(query);
  };

  return (
    <section className="card">
      <h2>Resumes that worked</h2>
      <p>Search by company or position to see each resume version you sent there and how far it got.</p>
      <form className="line" role="search" onSubmit={submit}>
        <label className="field grow">
          <span>Company or position</span>
          <input type="text" maxLength={160} placeholder="For example: Globex, or Data Analyst" value={query} onChange={(e) => setQuery(e.target.value)} />
        </label>
        <button type="submit">Search</button>
        {result && result.query !== '' && (
          <button type="button" className="secondary" onClick={() => { setQuery(''); void search(''); }}>Show all</button>
        )}
      </form>
      {error && <p className="error" role="alert">{error}</p>}
      {result && (
        <>
          <p className="fine" role="status">
            {result.query === '' ? `All ${plural(result.matched, 'application', 'applications')}.` : `${plural(result.matched, 'application matches', 'applications match')} “${result.query}”.`}
            {result.matched > 0 && result.matched < 10 && ' With this few, treat the counts as a record of what happened, not as proof one resume is better.'}
          </p>
          {result.resumes.length > 0 && (
            <table className="data">
              <thead>
                <tr>
                  <th scope="col">Resume version</th>
                  <th scope="col" className="num">Sent</th>
                  <th scope="col" className="num">Assessment</th>
                  <th scope="col" className="num">Interview</th>
                  <th scope="col" className="num">Offer</th>
                  <th scope="col">Furthest reached</th>
                  <th scope="col"><span className="sr">Details</span></th>
                </tr>
              </thead>
              <tbody>
                {result.resumes.map((r) => (
                  <ResumeRows key={r.versionId} resume={r} open={open === r.versionId} onToggle={() => setOpen(open === r.versionId ? undefined : r.versionId)} />
                ))}
              </tbody>
            </table>
          )}
        </>
      )}
    </section>
  );
}

function ResumeRows({ resume, open, onToggle }: { resume: ProvenResumes['resumes'][number]; open: boolean; onToggle: () => void }) {
  return (
    <>
      <tr>
        <th scope="row">{resume.versionName}</th>
        <td className="num">{resume.applications}</td>
        <td className="num">{resume.reached.assessment}</td>
        <td className="num">{resume.reached.interview}</td>
        <td className="num">{resume.reached.offer}</td>
        <td><span className={`status status-${resume.furthest === 'applied' ? 'follow_up' : resume.furthest}`}>{FURTHEST_LABELS[resume.furthest]}</span></td>
        <td><button type="button" className="link" aria-expanded={open} onClick={onToggle}>{open ? 'Hide' : 'Where'}</button></td>
      </tr>
      {open && (
        <tr className="sub">
          <td colSpan={7}>
            <ul className="plain">
              {resume.uses.map((u) => (
                <li key={u.applicationId}>
                  <span className={`status status-${u.status}`}>{STAGE_LABELS[u.status]}</span> {u.company}, {u.position}
                  <span className="fine"> · applied {day(u.appliedOn)} · got as far as: {FURTHEST_LABELS[u.furthest].toLowerCase()}</span>
                </li>
              ))}
            </ul>
          </td>
        </tr>
      )}
    </>
  );
}

export function OutcomesPage({ go }: { go: Go }) {
  const [filter, setFilter] = useState<OutcomeFilter>(ANY);
  const [tree, setTree] = useState<Tree>();
  const [applications, setApplications] = useState<Application[]>([]);
  const [companies, setCompanies] = useState<CompanySummary[]>([]);
  const [versions, setVersions] = useState<ResumeVersion[]>([]);
  const [selected, setSelected] = useState('applications');
  const [error, setError] = useState<string>();

  useEffect(() => {
    Promise.all([api.listApplications({}), api.listCompanies({}), api.listResumeVersions({})])
      .then(([a, c, v]) => {
        setApplications(a.applications);
        setCompanies(c.companies);
        setVersions(v.versions);
      })
      .catch((err) => setError(message(err)));
  }, []);

  useEffect(() => {
    let current = true;
    api
      .getOutcomeTree({ ...filter, title: filter.title.trim() })
      .then((t) => {
        if (!current) return;
        setTree(t);
        setError(undefined);
        // Keep the chosen node if it survives the filter; otherwise fall back to everything.
        setSelected((id) => (findNode(t.root, id) ? id : 'applications'));
      })
      .catch((err) => current && setError(message(err)));
    return () => {
      current = false;
    };
  }, [filter]);

  const node = tree ? (findNode(tree.root, selected) ?? tree.root) : undefined;
  const listed = useMemo(() => {
    const ids = new Set(node?.applicationIds ?? []);
    return applications.filter((a) => ids.has(a.id));
  }, [node, applications]);

  if (!tree) return <><h1>Outcomes</h1>{error && <p className="error" role="alert">{error}</p>}</>;

  if (tree.total === 0) {
    return (
      <>
        <h1>Outcomes</h1>
        <section className="card">
          <h2>Nothing to show yet</h2>
          <p>Once you log applications and record their stages, this page shows where they went: how many reached an assessment, an interview and an offer, and how the rest ended.</p>
          <button type="button" onClick={() => go('applications')}>Go to Applications</button>
        </section>
      </>
    );
  }

  const set = (patch: Partial<OutcomeFilter>) => setFilter((f) => ({ ...f, ...patch }));

  return (
    <>
      <h1>Outcomes</h1>
      <section className="card">
        <h2>Where your applications went</h2>
        <div className="filters">
          <label className="field">
            <span>Resume version</span>
            <select value={filter.resumeVersionId ?? ''} onChange={(e) => set({ resumeVersionId: e.target.value || null })}>
              <option value="">All versions</option>
              {versions.map((v) => <option key={v.id} value={v.id}>{v.name}</option>)}
            </select>
          </label>
          <label className="field">
            <span>Company</span>
            <select value={filter.companyId ?? ''} onChange={(e) => set({ companyId: e.target.value || null })}>
              <option value="">All companies</option>
              {companies.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
            </select>
          </label>
          <label className="field">
            <span>Title contains</span>
            <input type="text" maxLength={160} value={filter.title} onChange={(e) => set({ title: e.target.value })} />
          </label>
          <label className="field">
            <span>Applied from</span>
            <input type="date" value={filter.from ?? ''} onChange={(e) => set({ from: e.target.value || null })} />
          </label>
          <label className="field">
            <span>Applied to</span>
            <input type="date" value={filter.to ?? ''} onChange={(e) => set({ to: e.target.value || null })} />
          </label>
          <button type="button" className="secondary" disabled={!isFiltered(filter)} onClick={() => setFilter(ANY)}>Clear filters</button>
        </div>
        {error && <p className="error" role="alert">{error}</p>}
        <p className="fine" role="status">
          {isFiltered(filter) ? `Showing ${tree.root.count} of ${plural(tree.total, 'application', 'applications')}.` : `All ${plural(tree.total, 'application', 'applications')}.`}{' '}
          Read left to right. Select any node to list its applications below.
        </p>

        {tree.root.count === 0 ? (
          <p className="callout">No applications match these filters.</p>
        ) : (
          <>
            <OutcomeTree root={tree.root} selected={node!.id} onSelect={(n) => setSelected(n.id)} />
            <dl className="totals" aria-label="How these applications stand now">
              {tree.totals.map((t) => (
                <div key={t.kind}>
                  <dt><span className={`swatch swatch-${t.kind}`} aria-hidden="true" />{OUTCOME_LABELS[t.kind]}</dt>
                  <dd>{t.count}</dd>
                </div>
              ))}
            </dl>
          </>
        )}
      </section>

      {node && tree.root.count > 0 && (
        <section className="card" aria-live="polite">
          <h2>
            {node.id.split('/').map((k) => OUTCOME_LABELS[k as keyof typeof OUTCOME_LABELS]).join(' → ')} <span className="count">{node.count}</span>
          </h2>
          <table className="data">
            <thead>
              <tr>
                <th scope="col">Company and position</th>
                <th scope="col">Stages so far</th>
                <th scope="col">Resume sent</th>
              </tr>
            </thead>
            <tbody>
              {listed.map((a) => (
                <tr key={a.id}>
                  <th scope="row">{a.company.name}<br /><span className="fine">{a.position.title}</span></th>
                  <td>
                    <ol className="steps">
                      {a.stages.map((s, i) => (
                        <li key={s.id ?? `auto-${i}`}>
                          <span className={`status status-${s.stage}`}>{STAGE_LABELS[s.stage]}</span> <span className="fine">{day(s.occurredOn)}</span>
                        </li>
                      ))}
                    </ol>
                  </td>
                  <td>{a.resume.versionName}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </section>
      )}

      <ProvenResumesCard />
    </>
  );
}
