import { useEffect, useState } from 'react';
import type { FormEvent } from 'react';
import type { Board, CollectionReport, ListingSource, StarterList } from '@ffr/contract';
import type { Go } from '../App.tsx';
import { api } from '../api.ts';
import { message, when } from '../util.ts';

export const SOURCE_LABELS: Record<ListingSource, string> = {
  user: 'Added by you',
  greenhouse: 'Greenhouse',
  lever: 'Lever',
  ashby: 'Ashby',
  himalayas: 'Himalayas',
};

// Company boards confirmed to exist, offered as examples of the address format.
const EXAMPLES = ['https://boards.greenhouse.io/stripe', 'https://jobs.lever.co/palantir', 'https://jobs.ashbyhq.com/ramp'];

/** RR-10: collect active listings for the target's titles from the chosen sources. */
export function CollectCard({ go, onCollected }: { go: Go; onCollected: () => void }) {
  const [boards, setBoards] = useState<Board[]>([]);
  const [address, setAddress] = useState('');
  const [report, setReport] = useState<CollectionReport>();
  const [hasTarget, setHasTarget] = useState(true);
  const [starter, setStarter] = useState<StarterList>();
  const [notice, setNotice] = useState<string>();
  const [busy, setBusy] = useState<'add' | 'collect'>();
  const [error, setError] = useState<string>();

  const load = () =>
    Promise.all([api.listBoards({}), api.getTarget({}), api.getStarterList({})])
      .then(([b, t, s]) => {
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
        The app reads the public job boards of companies you add, and searches{' '}
        <a href="https://himalayas.app" target="_blank" rel="noreferrer noopener">Himalayas</a> for remote roles. It keeps US listings that match your target titles, level,
        employment type and work arrangement. Sites that prohibit collection, such as LinkedIn and Indeed, are never read: paste those listings instead.
      </p>

      {starter && (
        <div className="callout starter">
          <div className="row spaced">
            <div>
              <strong>Starter list: {starter.name}</strong>
              <p className="fine">
                {starter.readable.length} of the {starter.readable.length + starter.pasteOnly.length} companies on it publish their jobs on a board this app can read:{' '}
                {starter.readable.filter((c) => c.inFortune500).map((c) => c.company).join(', ')}; and, just below the Fortune 500,{' '}
                {starter.readable.filter((c) => !c.inFortune500).map((c) => c.company).join(', ')}.
              </p>
            </div>
            <button type="button" disabled={busy !== undefined || starterLeft === 0} onClick={addStarter}>
              {starterLeft === 0 ? 'All added' : `Add all ${starterLeft}`}
            </button>
          </div>
          <details>
            <summary>The other {starter.pasteOnly.length} companies, and why they are not included</summary>
            <p className="fine">
              These companies post jobs on their own sites or on systems such as Workday, which this app does not read. Open the careers page, then paste or save the listings you want.{' '}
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
        Works for careers pages on boards.greenhouse.io, jobs.lever.co and jobs.ashbyhq.com. Examples:{' '}
        {EXAMPLES.map((url, i) => (
          <span key={url}>
            {i > 0 && ', '}
            <button type="button" className="link" onClick={() => setAddress(url)}>{url.replace('https://', '')}</button>
          </span>
        ))}
        .
      </p>

      {error && <p className="error" role="alert">{error}</p>}
      {!hasTarget ? (
        <p className="callout">
          Set your target role first, so the app knows which listings to keep. <button type="button" className="link" onClick={() => go('target')}>Go to Target role</button>
        </p>
      ) : (
        <div className="row spaced">
          <p className="fine">Each company board is read at most once a day. Collecting sends nothing about you except the job titles searched for.</p>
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
