import { useEffect, useRef, useState } from 'react';
import type { FormEvent } from 'react';
import type { Board, CollectionProgress, CollectionSource, IndexProgress, KeyedSource, ListingSource, SourceKeyStatus, SourceResult, StarterList } from '@ffr/contract';
import type { Go } from '../App.tsx';
import { api } from '../api.ts';
import { message, when } from '../util.ts';

/** The sources a run can be told to ask, in the order they are shown. */
const SOURCE_CHOICES: { id: CollectionSource; label: string; note?: string; needs?: 'usajobs' | 'adzuna' | 'brightdata' }[] = [
  { id: 'linkedin', label: 'LinkedIn', note: 'through Bright Data, paid, several minutes', needs: 'brightdata' },
  { id: 'indeed', label: 'Indeed', note: 'through Bright Data, paid the same again, several minutes', needs: 'brightdata' },
  { id: 'boards', label: 'Company job boards', note: 'Greenhouse, Lever, Ashby' },
  { id: 'workday', label: 'Workday companies', note: 'slow' },
  { id: 'himalayas', label: 'Himalayas', note: 'remote jobs' },
  { id: 'simplify', label: 'Simplify’s public lists', note: 'internships and new graduates' },
  { id: 'usajobs', label: 'USAJOBS', needs: 'usajobs' },
  { id: 'adzuna', label: 'Adzuna', needs: 'adzuna' },
];

export const SOURCE_LABELS: Record<ListingSource, string> = {
  user: 'Added by you',
  greenhouse: 'Greenhouse',
  lever: 'Lever',
  ashby: 'Ashby',
  workday: 'Workday',
  himalayas: 'Himalayas',
  usajobs: 'USAJOBS',
  adzuna: 'Adzuna',
  linkedin: 'LinkedIn (through Bright Data)',
  simplify: 'Simplify’s public lists',
  indeed: 'Indeed (through Bright Data)',
};

// Company boards confirmed to exist, offered as examples of the address format.
const EXAMPLES = ['https://boards.greenhouse.io/stripe', 'https://jobs.lever.co/palantir', 'https://jobs.ashbyhq.com/ramp', 'https://intel.wd1.myworkdayjobs.com/External'];

/** RR-10: collect active listings for the target's titles from the chosen sources. */
export function CollectCard({ go, onCollected }: { go: Go; onCollected: () => void }) {
  const [boards, setBoards] = useState<Board[]>([]);
  const [address, setAddress] = useState('');
  const [progress, setProgress] = useState<CollectionProgress>();
  const [within, setWithin] = useState('');
  const [refresh, setRefresh] = useState(false);
  // Which sources a run asks. Remembered on this computer; Indeed starts off because it is paid for separately.
  const [chosen, setChosen] = useState<Record<string, boolean>>(() => {
    try {
      return { indeed: false, ...(JSON.parse(localStorage.getItem('ffr.collect.sources') ?? '{}') as Record<string, boolean>) };
    } catch {
      return { indeed: false };
    }
  });
  const on = (source: string) => chosen[source] !== false;
  const choose = (source: string, value: boolean) => {
    const next = { ...chosen, [source]: value };
    setChosen(next);
    localStorage.setItem('ffr.collect.sources', JSON.stringify(next));
  };
  const [linkedinLimit, setLinkedinLimit] = useState<50 | 100 | 250>(50);
  const timer = useRef<number | undefined>(undefined);
  const [hasTarget, setHasTarget] = useState(true);
  const [internshipTarget, setInternshipTarget] = useState(false);
  const [entryLevelToo, setEntryLevelToo] = useState(false);
  const [starters, setStarters] = useState<StarterList[]>([]);
  const [keys, setKeys] = useState<SourceKeyStatus>();
  const [notice, setNotice] = useState<string>();
  const [busy, setBusy] = useState<'add' | 'collect'>();
  const [error, setError] = useState<string>();

  const load = () =>
    Promise.all([api.listBoards({}), api.getTarget({}), api.getStarterLists({}), api.getSourceKeys({})])
      .then(([b, t, s, k]) => {
        setKeys(k);
        setBoards(b.boards);
        setStarters(s.lists);
        setHasTarget(t.target !== null);
        setInternshipTarget(t.target?.employmentType === 'internship');
      })
      .catch((err) => setError(message(err)));
  // A collection runs in the background on the server; the page asks how far it has got.
  const watch = (p: CollectionProgress) => {
    setProgress(p);
    window.clearTimeout(timer.current);
    if (p.state !== 'running') return;
    timer.current = window.setTimeout(() => {
      api
        .getCollectionProgress({})
        .then((next) => {
          watch(next);
          if (next.state !== 'running') {
            void load();
            onCollected();
          }
        })
        .catch((err) => setError(message(err)));
    }, 1500);
  };
  useEffect(() => {
    void load();
    // Pick up a run that was started before the page was opened.
    api.getCollectionProgress({}).then((p) => p.state === 'running' && watch(p)).catch(() => undefined);
    return () => window.clearTimeout(timer.current);
  }, []);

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
  const addStarter = (list: StarterList) =>
    void run('add', async () => {
      const result = await api.addStarterCompanies({ listId: list.id });
      setNotice(`Added ${result.added} ${result.added === 1 ? 'company' : 'companies'} from “${list.name}”.`);
      await load();
    });
  const collect = () =>
    void run('collect', async () => {
      watch(await api.startCollection({ postedWithinDays: within === '' ? null : Number(within), refresh, linkedinLimit, includeIndeed: on('indeed'), sources: SOURCE_CHOICES.map((s) => s.id).filter(on), entryLevelToo: internshipTarget && entryLevelToo }));
    });
  const stop = () => void api.stopCollection({}).catch((err) => setError(message(err)));
  const running = progress?.state === 'running';
  const uncatalogued = boards.filter((b) => b.source === 'workday' && !b.indexedAt).length;
  const removeMany = (list: StarterList | null) => {
    const count = list ? list.readable.filter((c) => c.added).length : boards.length;
    if (!window.confirm(`Remove ${count} ${count === 1 ? 'company' : 'companies'}${list ? ` from “${list.name}”` : ''}? Listings already collected are kept.`)) return;
    void run('add', async () => {
      const result = await api.removeBoards({ listId: list ? list.id : null });
      setNotice(`Removed ${result.removed} ${result.removed === 1 ? 'company' : 'companies'}.`);
      await load();
    });
  };
  const report = progress?.report ?? undefined;
  const rows: SourceResult[] = progress ? (report?.sources ?? progress.sources) : [];

  return (
    <section className="card">
      <h2>Collect listings for your target</h2>
      <p>
        The app reads the job boards and Workday careers sites of companies you add, and searches{' '}
        <a href="https://himalayas.app" target="_blank" rel="noreferrer noopener">Himalayas</a> for remote roles. For an internship or entry-level target it also reads{' '}
        <a href="https://github.com/SimplifyJobs" target="_blank" rel="noreferrer noopener">Simplify’s public lists</a> of internships and new-graduate jobs. With your own key it searches USAJOBS, Adzuna and,
        through Bright Data, LinkedIn. It keeps US listings that match your target titles, level, employment type and work arrangement. The app itself never reads LinkedIn or Indeed.
      </p>

      {starters.map((starter) => {
        const left = starter.readable.filter((c) => !c.added).length;
        return (
          <div key={starter.id} className="callout starter">
            <div className="row spaced">
              <div>
                <strong>Starter list: {starter.name}</strong>
                <p className="fine">
                  {starter.readable.length} companies this app can read{starter.pasteOnly.length > 0 && `, of ${starter.readable.length + starter.pasteOnly.length} on the list`}. {starter.note}
                </p>
              </div>
              <div className="row">
                {left > 0 && (
                  <button type="button" disabled={busy !== undefined || running} onClick={() => addStarter(starter)}>
                    Add all {left}
                  </button>
                )}
                {left < starter.readable.length && (
                  <button type="button" className="secondary" disabled={busy !== undefined || running} onClick={() => removeMany(starter)}>
                    Remove {left === 0 ? 'all' : 'the'} {starter.readable.length - left} added
                  </button>
                )}
              </div>
            </div>
            <details>
              <summary>Which companies</summary>
              <p className="fine">{starter.readable.map((c) => c.company).join(', ')}.</p>
              {starter.pasteOnly.length > 0 && (
                <>
                  <p className="fine">
                    Not readable: these post jobs on their own sites or on systems this app does not read, or their site could not be confirmed. Open the careers page, then paste or save the listings you want.
                  </p>
                  <ul className="columns">
                    {starter.pasteOnly.map((c) => (
                      <li key={c.company}>
                        {c.careersUrl ? <a href={c.careersUrl} target="_blank" rel="noreferrer noopener">{c.company}</a> : c.company}
                      </li>
                    ))}
                  </ul>
                </>
              )}
            </details>
          </div>
        );
      })}
      {notice && <p className="ok" role="status">{notice}</p>}

      <h3>
        Companies searched in each run <span className="count">{boards.length}</span>{' '}
        {boards.length > 1 && (
          <button type="button" className="link danger" disabled={busy !== undefined || running} onClick={() => removeMany(null)}>
            Remove all
          </button>
        )}
      </h3>
      {uncatalogued > 0 && (
        <p className="fine">
          {uncatalogued} of these {uncatalogued === 1 ? 'is a Workday company that is' : 'are Workday companies that are'} searched slowly, title by title: allow about {Math.max(1, Math.round(uncatalogued / 5))} {Math.round(uncatalogued / 5) <= 1 ? 'minute' : 'minutes'} for each job title. Remove them for a quick run, or catalogue them below.
        </p>
      )}
      {boards.length === 0 && <p className="fine">None yet. Without companies, only remote roles from Himalayas are collected.</p>}
      {boards.length > 0 && (
        <ul className="plain boards">
          {boards.map((b) => (
            <li key={b.id} className="row spaced">
              <span>
                <strong>{b.company}</strong> <span className="fine">· {SOURCE_LABELS[b.source]} · {b.lastFetchedAt ? `last read ${when(b.lastFetchedAt)}` : 'not read yet'}{b.indexedAt && ` · ${b.indexedJobs} jobs catalogued ${when(b.indexedAt)}`}</span>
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
        <>
          <fieldset className="sources">
            <legend>Search these</legend>
            {SOURCE_CHOICES.filter((s) => !s.needs || keys?.[s.needs].configured).map((s) => (
              <label key={s.id} className="check">
                <input type="checkbox" checked={on(s.id)} onChange={(e) => choose(s.id, e.target.checked)} disabled={running} />
                <span>{s.label}{s.note && <span className="fine"> · {s.note}</span>}</span>
              </label>
            ))}
            {/* The limit and its price belong to the paid sources only, so it sits with them and shows only when one is ticked. */}
            {keys?.brightdata.configured && (on('linkedin') || on('indeed')) && (
              <label className="field paid">
                <span>{[on('linkedin') && 'LinkedIn', on('indeed') && 'Indeed'].filter(Boolean).join(' and ')} only (paid, through Bright Data): postings per job title{on('linkedin') && on('indeed') ? ', from each' : ''}</span>
                <select value={linkedinLimit} onChange={(e) => setLinkedinLimit(Number(e.target.value) as 50 | 100 | 250)} disabled={running}>
                  <option value="50">Up to 50 (about $0.08 a title)</option>
                  <option value="100">Up to 100 (about $0.15 a title)</option>
                  <option value="250">Up to 250 (about $0.38 a title)</option>
                </select>
                <span className="fine">The other sources are free and are read in full.</span>
              </label>
            )}
          </fieldset>
          <div className="line options">
            <label className="field">
              <span>Posted</span>
              <select value={within} onChange={(e) => setWithin(e.target.value)} disabled={running}>
                <option value="">Any time</option>
                <option value="3">Last 3 days</option>
                <option value="7">Last 7 days</option>
                <option value="14">Last 14 days</option>
                <option value="30">Last 30 days</option>
              </select>
            </label>
            <label className="check">
              <input type="checkbox" checked={refresh} onChange={(e) => setRefresh(e.target.checked)} disabled={running} />
              <span>Ask every source again now, to pick up jobs posted today</span>
            </label>
            {internshipTarget && (
              <label className="check">
                <input type="checkbox" checked={entryLevelToo} onChange={(e) => setEntryLevelToo(e.target.checked)} disabled={running} />
                <span>Also keep entry-level full-time jobs, not only internships</span>
              </label>
            )}
            {running ? (
              <button type="button" className="secondary" onClick={stop}>Stop</button>
            ) : (
              <button type="button" disabled={busy !== undefined} onClick={collect}>Collect new listings</button>
            )}
          </div>
          <p className="fine">
            The app remembers what it has read. A source's answer is reused for a day unless you tick the box, a job that was opened once is never opened again, and jobs you already hold are skipped.
            Every company in the list above is searched; Workday companies come last because they are slow. You can leave this page while a run goes on.
            LinkedIn prices are Bright Data's rate in December 2026 ($1.50 for 1,000 postings), charged for every posting returned, and changing the number starts a new search.
            Collecting sends the job titles searched for and, to USAJOBS only, the email address saved with its key.
          </p>
        </>
      )}

      {hasTarget && <Catalogue boards={boards} onChange={() => void load()} />}

      {running && progress && (
        <p className="callout" role="status">
          <strong>{progress.current || 'Starting'}…</strong>
          <br />
          Found {progress.added} new {progress.added === 1 ? 'listing' : 'listings'} so far. {progress.done} of {progress.total} sources finished.
        </p>
      )}
      {progress?.state === 'failed' && <p className="error" role="alert">The collection stopped: {progress.error}</p>}

      {rows.length > 0 && (
        <div className="callout" role={report ? 'status' : undefined}>
          {report && (
            <p>
              <strong>{report.added} new {report.added === 1 ? 'listing' : 'listings'}</strong> for {report.titles.map((t) => `“${t}”`).join(', ')}.
              {report.reachedLimit && ' The limit for one run was reached; collect again for more.'}
              {report.stopped && ' You stopped the run; the companies not reached go first next time.'}
            </p>
          )}
          <table className="data">
            <thead>
              <tr>
                <th scope="col">Source</th>
                <th scope="col" className="num">Listings seen</th>
                <th scope="col" className="num">Fit your target</th>
                <th scope="col" className="num">Already held</th>
                <th scope="col" className="num">Added</th>
              </tr>
            </thead>
            <tbody>
              {[...rows].sort((x, y) => y.added - x.added || y.matched - x.matched || Number(x.error !== '') - Number(y.error !== '')).map((s, i) => (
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
  const [first, setFirst] = useState<Record<KeyedSource, string>>({ usajobs: '', adzuna: '', brightdata: '' });
  const [second, setSecond] = useState<Record<KeyedSource, string>>({ usajobs: '', adzuna: '', brightdata: '' });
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
      () =>
        source === 'usajobs'
          ? api.setUsajobsKey({ email: first.usajobs, key: second.usajobs })
          : source === 'adzuna'
            ? api.setAdzunaKey({ appId: first.adzuna, appKey: second.adzuna })
            : api.setBrightDataKey({ token: second.brightdata }),
      source,
    );
  };

  const SITES: { source: KeyedSource; name: string; about: string; signUp: string; firstLabel?: string; secondLabel: string }[] = [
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
    {
      source: 'brightdata',
      name: 'Bright Data',
      about:
        'LinkedIn postings with the full text, collected by Bright Data, a paid service: each posting it returns counts against your Bright Data account (5,000 a month were free in December 2026). The app asks for at most the number you choose for each job title (50 unless you change it), for every title in your target, and does not repeat a search within a day unless you tick the box to ask again. A search takes a minute or two.',
      signUp: 'https://brightdata.com/cp/setting/users',
      secondLabel: 'Bright Data API key',
    },
  ];

  return (
    <>
      <h3>Search sites that need your own key</h3>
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
              {site.firstLabel && (
                <label className="field grow">
                  <span>{site.firstLabel}</span>
                  <input type="text" autoComplete="off" maxLength={200} value={first[site.source]} onChange={(e) => setFirst({ ...first, [site.source]: e.target.value })} />
                </label>
              )}
              <label className="field grow">
                <span>{site.secondLabel}</span>
                <input type="password" autoComplete="off" maxLength={200} value={second[site.source]} onChange={(e) => setSecond({ ...second, [site.source]: e.target.value })} />
              </label>
              <button type="submit" className="secondary" disabled={disabled || saving || (site.firstLabel !== undefined && first[site.source].trim() === '') || second[site.source].trim() === ''}>Save key</button>
            </form>
          )}
        </div>
      ))}
      <p className="fine">Keys are kept on this computer with your model key and are sent only to the site they belong to.</p>
      {error && <p className="error" role="alert">{error}</p>}
    </>
  );
}

/**
 * The catalogue: every open job at each Workday company, read once on
 * purpose. After that, collecting for any title asks those companies almost
 * nothing.
 */
function Catalogue({ boards, onChange }: { boards: Board[]; onChange: () => void }) {
  const [progress, setProgress] = useState<IndexProgress>();
  const [error, setError] = useState<string>();
  const timer = useRef<number | undefined>(undefined);
  const watch = (p: IndexProgress) => {
    setProgress(p);
    window.clearTimeout(timer.current);
    if (p.state !== 'running') return;
    timer.current = window.setTimeout(() => {
      api
        .getCatalogueProgress({})
        .then((next) => {
          watch(next);
          // Each finished company shows its count in the list above.
          if (next.done !== p.done || next.state !== 'running') onChange();
        })
        .catch((err) => setError(message(err)));
    }, 3000);
  };
  useEffect(() => {
    api.getCatalogueProgress({}).then((p) => p.state !== 'idle' && watch(p)).catch(() => undefined);
    return () => window.clearTimeout(timer.current);
  }, []);

  const workday = boards.filter((b) => b.source === 'workday');
  if (workday.length === 0) return null;
  const catalogued = workday.filter((b) => b.indexedAt);
  const jobs = catalogued.reduce((sum, b) => sum + b.indexedJobs, 0);
  const running = progress?.state === 'running';
  const start = () => {
    setError(undefined);
    api.startCatalogue({}).then(watch).catch((err) => setError(message(err)));
  };
  const stop = () => void api.stopCatalogue({}).then(setProgress).catch((err) => setError(message(err)));

  return (
    <details className="catalogue" open={running || undefined}>
      <summary>
        Catalogue every Workday job, so a new job title needs no wait ({catalogued.length} of {workday.length} companies catalogued{jobs > 0 && `, ${jobs.toLocaleString()} jobs`})
      </summary>
      <p className="fine">
        Without a catalogue, each Workday company is searched again for every new job title. A catalogue reads each company's whole list of open jobs once (names, places and dates only), so any
        title is then matched on this computer. Workday is asked slowly: allow about two minutes for a company with 1,000 jobs, and a few hours for a long list. It is meant to be left running,
        overnight if need be. You can stop it and carry on later; companies already done are kept, and the oldest are redone first. Run it again every week or two to drop closed jobs.
        Ticking “Ask every source again now” when collecting adds each catalogued company's newest jobs.
      </p>
      <div className="line">
        {running ? (
          <button type="button" className="secondary" onClick={stop}>Stop cataloguing</button>
        ) : (
          <button type="button" className="secondary" onClick={start}>{catalogued.length > 0 ? 'Catalogue again' : 'Build the catalogue'}</button>
        )}
      </div>
      {running && progress && (
        <p className="callout" role="status">
          <strong>Cataloguing…</strong> {progress.done} of {progress.total} companies done{progress.current && `, now ${progress.current}`}. {progress.jobs.toLocaleString()} jobs read in this run.
        </p>
      )}
      {progress?.state === 'done' && (
        <p className="callout" role="status">
          {progress.stopped ? 'Stopped' : 'Finished'}: {progress.done} of {progress.total} companies, {progress.jobs.toLocaleString()} jobs read.
          {progress.failed.length > 0 && ` ${progress.failed.length} could not be read this time (${progress.failed.slice(0, 8).map((f) => f.company).join(', ')}${progress.failed.length > 8 ? '…' : ''}); run it again later for those.`}
        </p>
      )}
      {progress?.state === 'failed' && <p className="error" role="alert">Cataloguing stopped: {progress.error}</p>}
      {error && <p className="error" role="alert">{error}</p>}
    </details>
  );
}
