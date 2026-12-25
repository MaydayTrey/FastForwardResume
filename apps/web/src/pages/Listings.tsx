import { useEffect, useRef, useState } from 'react';
import type { FormEvent } from 'react';
import type { Arrangement, KitState, Listing, ListingDraft, ListingFreshness, ListingImport, ListingRequirements } from '@ffr/contract';
import type { Go } from '../App.tsx';
import { api } from '../api.ts';
import { day, fileToBase64, message, when } from '../util.ts';
import { CollectCard, SOURCE_LABELS } from './Collect.tsx';
import { KIND_LABELS } from './Patterns.tsx';
import { ARRANGEMENT_LABELS, entries } from './trackerLabels.ts';

const ORIGIN_LABELS: Record<Listing['origin'], string> = { pasted: 'Pasted', file: 'Saved file', batch: 'Batch import', collected: 'Collected' };

/** RR-9: add listings by pasting one, opening a saved one, or importing a batch file. */
export function ListingsPage({ go }: { go: Go }) {
  const [listings, setListings] = useState<Listing[]>();
  const [pasted, setPasted] = useState('');
  const [draft, setDraft] = useState<ListingDraft>();
  const [imported, setImported] = useState<ListingImport & { fileName: string }>();
  const [open, setOpen] = useState<string>();
  const [order, setOrder] = useState<'added' | 'posted'>('added');
  const [ageDir, setAgeDir] = useState<'' | 'newer' | 'older'>('');
  const [ageDays, setAgeDays] = useState('30');
  const [menu, setMenu] = useState(false);
  const [kits, setKits] = useState<Map<string, KitState>>(new Map());
  const [title, setTitle] = useState('');
  const [place, setPlace] = useState('');
  const [arrangement, setArrangement] = useState<Arrangement | 'none' | ''>('');
  const [hideApplied, setHideApplied] = useState(false);
  const [fresh, setFresh] = useState<ListingFreshness>();
  const [maxAge, setMaxAge] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string>();
  const [notice, setNotice] = useState<string>();
  const savedFile = useRef<HTMLInputElement>(null);
  const batchFile = useRef<HTMLInputElement>(null);

  const load = () =>
    api
      .listListings({})
      .then((r) => {
        setListings(r.listings);
        setKits(new Map(r.kits.map((k) => [k.listingId, k])));
        return api.getListingFreshness({}).then((f) => { setFresh(f); setMaxAge(String(f.maxAgeDays)); });
      })
      .catch((err) => setError(message(err)));
  useEffect(() => void load(), []);

  const run = async (action: () => Promise<void>) => {
    setError(undefined);
    setNotice(undefined);
    setBusy(true);
    try {
      await action();
    } catch (err) {
      setError(message(err));
    } finally {
      setBusy(false);
      if (savedFile.current) savedFile.current.value = '';
      if (batchFile.current) batchFile.current.value = '';
    }
  };

  const readPasted = (event: FormEvent) => {
    event.preventDefault();
    void run(async () => setDraft(await api.draftListingFromText({ text: pasted })));
  };
  const readFile = (file: File | undefined) => {
    if (!file) return;
    void run(async () => setDraft(await api.draftListingFromFile({ fileName: file.name, contentBase64: await fileToBase64(file) })));
  };
  const importBatch = (file: File | undefined) => {
    if (!file) return;
    void run(async () => {
      setImported(undefined);
      const result = await api.importListings({ fileName: file.name, contentBase64: await fileToBase64(file) });
      setImported({ ...result, fileName: file.name });
      await load();
    });
  };
  const save = (event: FormEvent) => {
    event.preventDefault();
    if (!draft) return;
    void run(async () => {
      const saved = await api.addListing(draft);
      setDraft(undefined);
      setPasted('');
      setNotice(`Added “${saved.title}” at ${saved.company}.`);
      await load();
    });
  };
  const remove = (listing: Listing) => {
    if (!window.confirm(`Delete the listing “${listing.title}” at ${listing.company}? This cannot be undone.`)) return;
    void run(async () => {
      await api.deleteListing({ listingId: listing.id });
      await load();
    });
  };
  const edit = <K extends keyof ListingDraft>(key: K, value: ListingDraft[K]) => setDraft((d) => (d ? { ...d, [key]: value } : d));

  // The same count the flag uses: from the posted date, or the day it was collected.
  const ageOf = (l: Listing) => Math.max(0, Math.round((Date.now() - Date.parse(`${l.postedOn ?? l.addedAt.slice(0, 10)}T00:00:00Z`)) / 86_400_000));
  // RR-40: every word typed must appear, in any order, so "data intern" finds "Data Analyst Intern".
  const has = (text: string, typed: string) => typed.toLowerCase().split(/\s+/).filter(Boolean).every((word) => text.toLowerCase().includes(word));
  const oldDays = new Map((fresh?.old ?? []).map((o) => [o.id, o.days]));
  const tidy = (duplicates: boolean, old: boolean) => {
    const count = duplicates ? (fresh?.duplicates ?? []).reduce((n, g) => n + g.remove.length, 0) : (fresh?.old ?? []).length;
    if (!window.confirm(`Remove ${count} listing${count === 1 ? '' : 's'}${duplicates ? ' that look like copies' : ' older than the limit'}? What was read from them goes too. This cannot be undone.`)) return;
    void run(async () => {
      const r = await api.tidyListings({ duplicates, old });
      setNotice(`Removed ${r.removedDuplicates + r.removedOld} listing${r.removedDuplicates + r.removedOld === 1 ? '' : 's'}.`);
      await load();
    });
  };
  const active = (arrangement !== '' ? 1 : 0) + (ageDir !== '' ? 1 : 0) + (hideApplied ? 1 : 0);
  const filtering = active > 0 || title.trim() !== '' || place.trim() !== '';
  const clear = () => { setTitle(''); setPlace(''); setArrangement(''); setAgeDir(''); setHideApplied(false); };
  const saveMaxAge = () => { const n = Number(maxAge); if (fresh && n !== fresh.maxAgeDays) api.saveListingMaxAge({ maxAgeDays: n }).then(setFresh).catch((err) => { setError(message(err)); setMaxAge(String(fresh.maxAgeDays)); }); };
  const shown = (listings ?? [])
    .filter((l) => ageDir === '' || (ageDir === 'newer' ? ageOf(l) < Number(ageDays) : ageOf(l) > Number(ageDays)))
    .filter((l) => has(`${l.title} ${l.company}`, title) && has(l.location, place))
    .filter((l) => arrangement === '' || (arrangement === 'none' ? l.arrangement === null : l.arrangement === arrangement))
    .filter((l) => !hideApplied || !kits.get(l.id)?.applicationId)
    .sort((a, b) => (order === 'posted' ? (b.postedOn ?? '').localeCompare(a.postedOn ?? '') : 0));

  return (
    <>
      <h1>Listings</h1>
      <p className="fine">Add the job listings you are interested in. They stay on this computer. Collect them from company job boards, or add them yourself by pasting, opening a saved file or importing a batch.</p>
      {notice && <p className="ok" role="status">{notice}</p>}
      {error && <p className="error" role="alert">{error}</p>}

      {draft ? (
        <form className="card" onSubmit={save}>
          <h2>Check the listing</h2>
          <p>This is a first reading of {draft.origin === 'file' ? `“${draft.sourceFileName}”` : 'what you pasted'}. Correct anything that is wrong, then save it.</p>
          <div className="grid">
            <label className="field">
              <span>Job title</span>
              <input type="text" required minLength={2} maxLength={160} value={draft.title} onChange={(e) => edit('title', e.target.value)} />
            </label>
            <label className="field">
              <span>Company</span>
              <input type="text" required maxLength={160} value={draft.company} onChange={(e) => edit('company', e.target.value)} />
            </label>
            <label className="field wide">
              <span>Link (optional)</span>
              <input type="url" maxLength={600} placeholder="https://" value={draft.link} onChange={(e) => edit('link', e.target.value)} />
            </label>
            <label className="field">
              <span>Location (optional)</span>
              <input type="text" maxLength={160} value={draft.location} onChange={(e) => edit('location', e.target.value)} />
            </label>
            <label className="field">
              <span>Work arrangement</span>
              <select value={draft.arrangement ?? ''} onChange={(e) => edit('arrangement', (e.target.value || null) as Arrangement | null)}>
                <option value="">Not stated</option>
                {entries(ARRANGEMENT_LABELS).map(([v, l]) => <option key={v} value={v}>{l}</option>)}
              </select>
            </label>
            <label className="field wide">
              <span>Listing text</span>
              <textarea rows={10} value={draft.text} onChange={(e) => edit('text', e.target.value)} />
            </label>
          </div>
          <div className="row spaced">
            <p className="fine">Nothing is saved until you choose Save listing.</p>
            <div className="row">
              <button type="button" className="secondary" onClick={() => setDraft(undefined)}>Discard</button>
              <button type="submit" disabled={busy}>Save listing</button>
            </div>
          </div>
        </form>
      ) : (
        <>
          <CollectCard go={go} onCollected={() => void load()} />

          <form className="card" onSubmit={readPasted}>
            <h2>Paste a listing</h2>
            <label className="field">
              <span>Listing text, copied from the job page</span>
              <textarea rows={7} value={pasted} onChange={(e) => setPasted(e.target.value)} />
            </label>
            <div className="row spaced">
              <p className="fine">The title, company and link are read from the text for you to check.</p>
              <button type="submit" disabled={busy || pasted.trim().length < 20}>Read listing</button>
            </div>
          </form>

          <section className="card">
            <h2>Open a saved listing</h2>
            <p>A web page saved from your browser (.html), a PDF, a Word .docx file or a text file, up to 5 MB.</p>
            <input ref={savedFile} type="file" aria-label="Saved listing file" accept=".html,.htm,.pdf,.docx,.txt,.md" disabled={busy} onChange={(e) => readFile(e.target.files?.[0])} />
          </section>

          <section className="card">
            <h2>Import a batch file</h2>
            <p>
              Many listings at once, as .csv, .json or .jsonl, up to 500 per file. Each listing needs a <code>title</code> and a <code>company</code>; <code>link</code>,{' '}
              <code>location</code>, <code>arrangement</code> and <code>description</code> are used when present. Listings you already have are left alone.
            </p>
            <input ref={batchFile} type="file" aria-label="Batch file of listings" accept=".csv,.json,.jsonl,.ndjson" disabled={busy} onChange={(e) => importBatch(e.target.files?.[0])} />
            {imported && (
              <div className="callout" role="status">
                <p>
                  <strong>{imported.fileName}:</strong> {imported.added.length} added
                  {imported.duplicates > 0 && `, ${imported.duplicates} already held`}
                  {imported.skipped.length > 0 && `, ${imported.skipped.length} skipped`}.
                </p>
                {imported.skipped.length > 0 && (
                  <ul>
                    {imported.skipped.slice(0, 20).map((s) => <li key={s.row}>Row {s.row}: {s.reason}</li>)}
                    {imported.skipped.length > 20 && <li>And {imported.skipped.length - 20} more.</li>}
                  </ul>
                )}
              </div>
            )}
          </section>
        </>
      )}

      <section className="card">
        <h2>Your listings <span className="count">{listings?.length ?? 0}</span></h2>
        {listings && listings.length === 0 && <p className="fine">None yet.</p>}
        {listings && listings.length > 0 && (
          <div className="filters">
            <label className="field">
              <span>Title or company</span>
              <input type="text" value={title} placeholder="Any" onChange={(e) => setTitle(e.target.value)} />
            </label>
            <label className="field">
              <span>Location</span>
              <input type="text" value={place} placeholder="Any" onChange={(e) => setPlace(e.target.value)} />
            </label>
            <label className="field">
              <span>Order</span>
              <select value={order} onChange={(e) => setOrder(e.target.value as 'added' | 'posted')}>
                <option value="added">Newest added first</option>
                <option value="posted">Newest posted first</option>
              </select>
            </label>
            <div className="field filter-menu">
              <span>&nbsp;</span>
              <button type="button" className="secondary" aria-expanded={menu} onClick={() => setMenu(!menu)}>Filters{active > 0 ? ` (${active})` : ''} {menu ? '▴' : '▾'}</button>
              {menu && (
                <div className="filter-panel" role="group" aria-label="Filters">
                  <label className="field">
                    <span>Arrangement</span>
                    <select value={arrangement} onChange={(e) => setArrangement(e.target.value as Arrangement | 'none' | '')}>
                      <option value="">Any</option>
                      {entries(ARRANGEMENT_LABELS).map(([value, label]) => <option key={value} value={value}>{label}</option>)}
                      <option value="none">Not stated</option>
                    </select>
                  </label>
                  <div className="field">
                    <span>Age</span>
                    <div className="row">
                      <select aria-label="Newer or older" value={ageDir} onChange={(e) => setAgeDir(e.target.value as '' | 'newer' | 'older')}>
                        <option value="">Any age</option>
                        <option value="newer">Newer than</option>
                        <option value="older">Older than</option>
                      </select>
                      <select aria-label="Days" value={ageDays} disabled={ageDir === ''} onChange={(e) => setAgeDays(e.target.value)}>
                        <option value="7">a week</option>
                        <option value="14">14 days</option>
                        <option value="30">30 days</option>
                        <option value="60">60 days</option>
                        {fresh && !['7', '14', '30', '60'].includes(String(fresh.maxAgeDays)) && <option value={String(fresh.maxAgeDays)}>{fresh.maxAgeDays} days (your flag)</option>}
                      </select>
                    </div>
                  </div>
                  <label className="field checks"><span>Applied</span><label><input type="checkbox" checked={hideApplied} onChange={(e) => setHideApplied(e.target.checked)} /> Hide applied</label></label>
                  {fresh && (
                    <label className="field">
                      <span>Flag as old after (days)</span>
                      <input type="number" min={7} max={365} value={maxAge} onChange={(e) => setMaxAge(e.target.value)} onBlur={saveMaxAge} />
                    </label>
                  )}
                  <p className="fine">Age is counted from the day the employer posted it, or the day it was collected when that is not known.</p>
                  <div className="row spaced">
                    <button type="button" className="link" onClick={clear}>Clear filters</button>
                    <button type="button" onClick={() => setMenu(false)}>Done</button>
                  </div>
                </div>
              )}
            </div>
          </div>
        )}
        {fresh && listings && listings.length > 0 && (
          <div className="callout freshness">
            <p>
              <strong>Keeping these fresh.</strong>{' '}
              {fresh.old.length === 0 ? `None is older than ${fresh.maxAgeDays} days.` : `${fresh.old.length} ${fresh.old.length === 1 ? 'is' : 'are'} older than ${fresh.maxAgeDays} days and may be closed.`}{' '}
              {fresh.duplicates.length === 0 ? 'No job is held twice.' : `${fresh.duplicates.reduce((n, g) => n + g.remove.length, 0)} look like copies of a job already held (same company, title and place, found through another source).`}
            </p>
            <div className="row">
              {fresh.old.length > 0 && <button type="button" className="link" onClick={() => { setAgeDir('older'); setAgeDays(String(fresh.maxAgeDays)); }}>Show them</button>}
              {fresh.duplicates.length > 0 && <button type="button" className="secondary" disabled={busy} onClick={() => void tidy(true, false)}>Remove the copies</button>}
              {fresh.old.length > 0 && <button type="button" className="secondary" disabled={busy} onClick={() => void tidy(false, true)}>Remove the old ones</button>}
            </div>
            <p className="fine">The age limit is set under Filters. A listing you have started an application for is never removed. To bring in new postings, run “Collect” above with “refresh” ticked.</p>
          </div>
        )}
        {listings && listings.length > 0 && filtering && (
          <p className="fine" role="status">
            Showing {shown.length} of {listings.length}{ageDir !== '' && ` (${ageDir === 'newer' ? 'newer' : 'older'} than ${ageDays} days)`}.{' '}
            <button type="button" className="link" onClick={clear}>Clear filters</button>
          </p>
        )}
        {listings && listings.length > 0 && (
          <table className="data">
            <thead>
              <tr>
                <th scope="col">Title</th>
                <th scope="col">Company</th>
                <th scope="col">Arrangement</th>
                <th scope="col">Added</th>
                <th scope="col"><span className="sr">Actions</span></th>
              </tr>
            </thead>
            <tbody>
              {shown.map((l) => (
                <ListingRows key={l.id} listing={l} oldDays={oldDays.get(l.id)} kit={kits.get(l.id)} open={open === l.id} onToggle={() => setOpen(open === l.id ? undefined : l.id)} onDelete={() => remove(l)} />
              ))}
            </tbody>
          </table>
        )}
      </section>
    </>
  );
}

function ListingRows({ listing, oldDays, kit, open, onToggle, onDelete }: { listing: Listing; oldDays: number | undefined; kit: KitState | undefined; open: boolean; onToggle: () => void; onDelete: () => void }) {
  const [requirements, setRequirements] = useState<ListingRequirements | null>();
  useEffect(() => {
    if (!open) return;
    api
      .getListingRequirements({ listingId: listing.id })
      .then((r) => setRequirements(r.requirements))
      .catch(() => setRequirements(null));
  }, [open, listing.id]);
  return (
    <>
      <tr>
        <th scope="row">
          {listing.title}
          {oldDays !== undefined && <> <span className="status status-withdrawn" title="Older than your limit; it may be closed.">{oldDays} days old</span></>}
          {kit?.applicationId && <span className="status status-applied">Applied</span>}
          {listing.location && <><br /><span className="fine">{listing.location}</span></>}
        </th>
        <td>{listing.company}</td>
        <td>{listing.arrangement ? ARRANGEMENT_LABELS[listing.arrangement] : <span className="fine">Not stated</span>}</td>
        <td>
          <span className="fine">
            {when(listing.addedAt)}
            <br />
            {listing.source === 'adzuna' ? (
              <>From <a href="https://www.adzuna.com" target="_blank" rel="noreferrer noopener">Adzuna</a>, opening lines only</>
            ) : listing.source === 'simplify' ? (
              <>From <a href="https://github.com/SimplifyJobs" target="_blank" rel="noreferrer noopener">Simplify’s public lists</a>{listing.text.length < 200 && ', link only'}</>
            ) : listing.origin === 'collected' ? `From ${SOURCE_LABELS[listing.source]}` : ORIGIN_LABELS[listing.origin]}
            {listing.postedOn && <>, posted {day(listing.postedOn)}</>}
          </span>
        </td>
        <td className="actions">
          {(listing.applyLink || listing.link) && (
            <a href={listing.applyLink || listing.link} target="_blank" rel="noreferrer noopener" aria-label={`Open the posting for ${listing.title} at ${listing.company} in a new tab`}>Open posting</a>
          )}
          <a href={`#apply/${listing.id}`} aria-label={`Application kit for ${listing.title} at ${listing.company}`}>{kit?.applicationId ? 'Kit' : 'Apply'}</a>
          <button type="button" className="link" aria-expanded={open} onClick={onToggle}>{open ? 'Hide' : 'Details'}</button>
          <button type="button" className="link danger" aria-label={`Delete ${listing.title} at ${listing.company}`} onClick={onDelete}>Delete</button>
        </td>
      </tr>
      {open && (
        <tr className="sub">
          <td colSpan={5}>
            {requirements && (
              <div className="reqs">
                <strong>Requirements read from this listing</strong>
                {requirements.requirements.length === 0 && <p className="fine">None were found.</p>}
                <ul className="plain">
                  {requirements.requirements.map((r, i) => (
                    <li key={i}>
                      <span className={`status req-${r.importance}`}>{r.importance === 'required' ? 'Required' : 'Preferred'}</span> {r.name}
                      <span className="fine"> · {KIND_LABELS[r.kind]} · “{r.detail}”</span>
                    </li>
                  ))}
                </ul>
              </div>
            )}
            {requirements === null && listing.text && <p className="fine">Not read into requirements yet. Do that on the Patterns page.</p>}
            {listing.text ? <pre className="listing-text">{listing.text}</pre> : <p className="fine">No text was provided for this listing.</p>}
          </td>
        </tr>
      )}
    </>
  );
}
