import { useEffect, useState } from 'react';
import type { FormEvent } from 'react';
import type { Board, CollectionReport, KeyedSource, ListingSource, SourceKeyStatus, StarterList } from '@ffr/contract';
import type { Go } from '../App.tsx';
import { api } from '../api.ts';
import { message, when } from '../util.ts';

export const SOURCE_LABELS: Record<ListingSource, string> = {
  user: 'Added by you',
  greenhouse: 'Greenhouse',
  lever: 'Lever',
  ashby: 'Ashby',
  workday: 'Workday',
  himalayas: 'Himalayas',
  usajobs: 'USAJOBS',
  adzuna: 'Adzuna',
};

// Company boards confirmed to exist, offered as examples of the address format.
const EXAMPLES = ['https://boards.greenhouse.io/stripe', 'https://jobs.lever.co/palantir', 'https://jobs.ashbyhq.com/ramp', 'https://intel.wd1.myworkdayjobs.com/External'];

/** RR-10: collect active listings for the target's titles from the chosen sources. */
export function CollectCard({ go, onCollected }: { go: Go; onCollected: () => void }) {
  const [boards, setBoards] = useState<Board[]>([]);
  const [address, setAddress] = useState('');
  const [report, setReport] = useState<CollectionReport>();
  const [hasTarget, setHasTarget] = useState(true);
  const [starter, setStarter] = useState<StarterList>();
  const [keys, setKeys] = useState<SourceKeyStatus>();
  const [notice, setNotice] = useState<string>();
  const [busy, setBusy] = useState<'add' | 'collect'>();
  const [error, setError] = useState<string>();

  const load = () =>
    Promise.all([api.listBoards({}), api.getTarget({}), api.getStarterList({}), api.getSourceKeys({})])
      .then(([b, t, s, k]) => {
        setKeys(k);
        setBoards(b.boards);
        setStarter(s);
        setHasTarget(t.target !== null);
      })
      .catch((err) => setError(message(err)));
  useEffect(() => void load(), []);

  const run = async (kind: 'add' | 'collect', action: () => Promise<void>) => {
    setError(undefined);
    setNotice(undefined);
    setBusy(kind);
    try {
      await action();
    } catch (err) {
      setError(message(err));
    } finally {
      setBusy(undefined);
    }
  };

  const add = (event: FormEvent) => {
    event.preventDefault();
    void run('add', async () => {
      await api.addBoard({ url: address });
      setAddress('');
      await load();
    });
  };
  const remove = (board: Board) =>
    void run('add', async () => {
      await api.removeBoard({ boardId: board.id });
      await load();
    });
  const addStarter = () =>
    void run('add', async () => {
      const result = await api.addStarterCompanies({});
      setNotice(`Added ${result.added} ${result.added === 1 ? 'company' : 'companies'} from the starter list.`);
      await load();
    });
  const starterLeft = starter ? starter.readable.filter((c) => !c.added).length : 0;
  const collect = () =>
    void run('collect', async () => {
      setReport(undefined);
      setReport(await api.collectListings({}));
      await load();
      onCollected();
    });

  return (
    <section className="card">
      <h2>Collect listings for your target</h2>
      <p>
        The app reads the job boards and Workday careers sites of companies you add, and searches{' '}
        <a href="https://himalayas.app" target="_blank" rel="noreferrer noopener">Himalayas</a> for remote roles. With a free key it also searches USAJOBS and Adzuna. It keeps US
        listings that match your target titles, level, employment type and work arrangement. LinkedIn and Indeed are never read.
      </p>

      {starter && (
        <div className="callout starter">
          <div className="row spaced">
            <div>
              <strong>Starter list: {starter.name}</strong>
              <p className="fine">
                {starter.readable.length} of the {starter.readable.length + starter.pasteOnly.length} companies on it can be read:{' '}
                {starter.readable.map((c) => c.company).join(', ')}.
              </p>
            </div>
            <button type="button" disabled={busy !== undefined || starterLeft === 0} onClick={addStarter}>
              {starterLeft === 0 ? 'All added' : `Add all ${starterLeft}`}
            </button>
          </div>
          <details>
            <summary>The other {starter.pasteOnly.length} companies, and why they are not included</summary>
            <p className="fine">
              These companies post jobs on their own sites or on systems this app does not read, or their site could not be confirmed. Open the careers page, then paste or save the listings you want.{' '}
              {starter.note}
            </p>
            <ul className="columns">
              {starter.pasteOnly.map((c) => (
                <li key={c.company}>
                  {c.careersUrl ? <a href={c.careersUrl} target="_blank" rel="noreferrer noopener">{c.company}</a> : c.company}
                </li>
              ))}
            </ul>
          </details>
        </div>
      )}
      {notice && <p className="ok" role="status">{notice}</p>}

      <h3>Companies <span className="count">{boards.length}</span></h3>
      {boards.length === 0 && <p className="fine">None yet. Without companies, only remote roles from Himalayas are collected.</p>}
      {boards.length > 0 && (
        <ul className="plain boards">
          {boards.map((b) => (
            <li key={b.id} className="row spaced">
              <span>
                <strong>{b.company}</strong> <span className="fine">· {SOURCE_LABELS[b.source]} · {b.lastFetchedAt ? `last read ${when(b.lastFetchedAt)}` : 'not read yet'}</span>
              </span>
              <button type="button" className="link danger" disabled={busy !== undefined} aria-label={`Remove ${b.company}`} onClick={() => remove(b)}>Remove</button>
            </li>
          ))}
        </ul>
      )}
      <form className="line" onSubmit={add}>
        <label className="field grow">
          <span>Add a company by the address of its careers page or of one of its job listings</span>
          <input type="text" maxLength={600} placeholder="https://boards.greenhouse.io/company" value={address} onChange={(e) => setAddress(e.target.value)} />
        </label>
        <button type="submit" className="secondary" disabled={busy !== undefined || address.trim().length < 4}>{busy === 'add' ? 'Checking…' : 'Add company'}</button>
      </form>
      <p className="fine">
        Works for careers pages on boards.greenhouse.io, jobs.lever.co, jobs.ashbyhq.com and Workday (an address containing myworkdayjobs.com). Examples:{' '}
        {EXAMPLES.map((url, i) => (
          <span key={url}>
            {i > 0 && ', '}
            <button type="button" className="link" onClick={() => setAddress(url)}>{url.replace('https://', '')}</button>
          </span>
        ))}
        .
      </p>

      {keys && <SourceKeys keys={keys} disabled={busy !== undefined} onChange={setKeys} />}

      {error && <p className="error" role="alert">{error}</p>}
      {!hasTarget ? (
        <p className="callout">
          Set your target role first, so the app knows which listings to keep. <button type="button" className="link" onClick={() => go('target')}>Go to Target role</button>
        </p>
      ) : (
        <div className="row spaced">
          <p className="fine">
            Each answer is kept for a day, so nothing is asked twice in a day. Workday sites are asked slowly and may ask the app to wait; collect again later to pick up the rest.
            Collecting sends the job titles searched for and, to USAJOBS only, the email address saved with its key.
          </p>
          <button type="button" disabled={busy !== undefined} onClick={collect}>{busy === 'collect' ? 'Collecting…' : 'Collect listings'}</button>
        </div>
      )}

      {report && (
        <div className="callout" role="status">
          <p>
            <strong>{report.added} new {report.added === 1 ? 'listing' : 'listings'}</strong> for {report.titles.map((t) => `“${t}”`).join(', ')}.
            {report.reachedLimit && ' The limit for one run was reached; collect again for more.'}
          </p>
          <table className="data">
            <thead>
              <tr>
                <th scope="col">Source</th>
                <th scope="col" className="num">Listings there</th>
                <th scope="col" className="num">Fit your target</th>
                <th scope="col" className="num">Already held</th>
                <th scope="col" className="num">Added</th>
              </tr>
            </thead>
            <tbody>
              {report.sources.map((s, i) => (
                <tr key={`${s.source}-${s.label}-${i}`}>
                  <th scope="row">{s.label}{s.label !== SOURCE_LABELS[s.source] && <span className="fine"> · {SOURCE_LABELS[s.source]}</span>}</th>
                  {s.error ? (
                    <td colSpan={4}><span className="error-text">Could not be read: {s.error}</span></td>
                  ) : (
                    <>
                      <td className="num">{s.fetched}</td>
                      <td className="num">{s.matched}</td>
                      <td className="num">{s.duplicates}</td>
                      <td className="num">{s.added}</td>
                    </>
                  )}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </section>
  );
}

/** Keys for the two search sites that need one. A saved key is never shown again. */
function SourceKeys({ keys, disabled, onChange }: { keys: SourceKeyStatus; disabled: boolean; onChange: (keys: SourceKeyStatus) => void }) {
  const [first, setFirst] = useState({ usajobs: '', adzuna: '' });
  const [second, setSecond] = useState({ usajobs: '', adzuna: '' });
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string>();

  const act = async (action: () => Promise<SourceKeyStatus>, source: KeyedSource) => {
    setError(undefined);
    setSaving(true);
    try {
      onChange(await action());
      setFirst((v) => ({ ...v, [source]: '' }));
      setSecond((v) => ({ ...v, [source]: '' }));
    } catch (err) {
      setError(message(err));
    } finally {
      setSaving(false);
    }
  };
  const save = (source: KeyedSource) => (event: FormEvent) => {
    event.preventDefault();
    void act(
      () => (source === 'usajobs' ? api.setUsajobsKey({ email: first.usajobs, key: second.usajobs }) : api.setAdzunaKey({ appId: first.adzuna, appKey: second.adzuna })),
      source,
    );
  };

  const SITES: { source: KeyedSource; name: string; about: string; signUp: string; firstLabel: string; secondLabel: string }[] = [
    {
      source: 'usajobs',
      name: 'USAJOBS',
      about: 'Federal jobs, including internships for students, with the full text.',
      signUp: 'https://developer.usajobs.gov/APIRequest/',
      firstLabel: 'Email address the key was issued to',
      secondLabel: 'USAJOBS key',
    },
    {
      source: 'adzuna',
      name: 'Adzuna',
      about: 'Jobs across many employers. Adzuna gives only the opening lines, so these are for finding jobs and are not read for requirements.',
      signUp: 'https://developer.adzuna.com/signup',
      firstLabel: 'Application ID',
      secondLabel: 'Application key',
    },
  ];

  return (
    <>
      <h3>Search sites that need a free key</h3>
      {SITES.map((site) => (
        <div key={site.source} className="keyed">
          <p>
            <strong>{site.name}</strong> <span className="fine">· {keys[site.source].configured ? `key saved ${when(keys[site.source].savedAt ?? '')}` : 'no key saved'}</span>
            <br />
            <span className="fine">
              {site.about} <a href={site.signUp} target="_blank" rel="noreferrer noopener">Ask {site.name} for a key</a>.
            </span>
          </p>
          {keys[site.source].configured ? (
            <button type="button" className="link danger" disabled={disabled || saving} onClick={() => void act(() => api.removeSourceKey({ source: site.source }), site.source)}>
              Remove the {site.name} key
            </button>
          ) : (
            <form className="line" onSubmit={save(site.source)}>
              <label className="field grow">
                <span>{site.firstLabel}</span>
                <input type="text" autoComplete="off" maxLength={200} value={first[site.source]} onChange={(e) => setFirst({ ...first, [site.source]: e.target.value })} />
              </label>
              <label className="field grow">
                <span>{site.secondLabel}</span>
                <input type="password" autoComplete="off" maxLength={200} value={second[site.source]} onChange={(e) => setSecond({ ...second, [site.source]: e.target.value })} />
              </label>
              <button type="submit" className="secondary" disabled={disabled || saving || first[site.source].trim() === '' || second[site.source].trim() === ''}>Save key</button>
            </form>
          )}
        </div>
      ))}
      <p className="fine">Keys are kept on this computer with your model key and are sent only to the site they belong to.</p>
      {error && <p className="error" role="alert">{error}</p>}
    </>
  );
}
