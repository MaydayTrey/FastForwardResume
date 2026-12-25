import { useEffect, useState } from 'react';
import type { FormEvent } from 'react';
import type { Arrangement, EmploymentType, ExperienceLevel, RoleSummary, Target, TargetInput } from '@ffr/contract';
import type { Go } from '../App.tsx';
import { api } from '../api.ts';
import { message } from '../util.ts';

const LEVELS: [ExperienceLevel, string][] = [
  ['entry', 'Entry level (no experience yet)'],
  ['junior', 'Junior (about 1 to 2 years)'],
  ['mid', 'Mid level'],
  ['senior', 'Senior'],
];
const TYPES: [EmploymentType, string][] = [
  ['full_time', 'Full-time'],
  ['part_time', 'Part-time'],
  ['internship', 'Internship'],
];
const ARRANGEMENTS: [Arrangement, string][] = [
  ['remote', 'Remote'],
  ['hybrid', 'Hybrid'],
  ['on_site', 'On-site'],
];

const EMPTY: TargetInput = { title: '', level: 'entry', employmentType: 'full_time', arrangements: [], location: '' };

const sameSet = (a: string[], b: string[]) => a.length === b.length && a.every((v) => b.includes(v));

export function TargetPage({ keyConfigured, go }: { keyConfigured: boolean | undefined; go: Go }) {
  const [target, setTarget] = useState<Target | null>();
  const [form, setForm] = useState<TargetInput>(EMPTY);
  const [chosen, setChosen] = useState<string[]>([]);
  const [busy, setBusy] = useState<'save' | 'discover' | 'choose' | 'describe'>();
  const [summary, setSummary] = useState<RoleSummary | null>(null);
  const loadSummary = () => api.getRoleSummary({}).then((r) => setSummary(r.summary)).catch(() => setSummary(null));
  // A summary belongs to one title, level and type, so it is looked up again whenever the saved target changes.
  useEffect(() => void loadSummary(), [target?.title, target?.level, target?.employmentType]);
  const describe = async () => {
    setError(undefined);
    setBusy('describe');
    try {
      setSummary((await api.writeRoleSummary({})).summary);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'That did not work.');
    } finally {
      setBusy(undefined);
    }
  };
  const [error, setError] = useState<string>();

  const show = (t: Target | null) => {
    setTarget(t);
    if (t) {
      setForm({ title: t.title, level: t.level, employmentType: t.employmentType, arrangements: t.arrangements, location: t.location });
      setChosen(t.chosenTitles);
    }
  };

  useEffect(() => {
    api
      .getTarget({})
      .then(({ target: t }) => show(t))
      .catch((err) => setError(message(err)));
  }, []);

  const run = async (kind: 'save' | 'discover' | 'choose', action: () => Promise<Target>) => {
    setError(undefined);
    setBusy(kind);
    try {
      show(await action());
    } catch (err) {
      setError(message(err));
    } finally {
      setBusy(undefined);
    }
  };

  const formDirty =
    !target ||
    form.title.trim() !== target.title ||
    form.level !== target.level ||
    form.employmentType !== target.employmentType ||
    form.location.trim() !== target.location ||
    !sameSet(form.arrangements, target.arrangements);
  const formValid = form.title.trim().length >= 2 && form.arrangements.length > 0;
  const roleChanged =
    target !== null &&
    target !== undefined &&
    (form.title.trim().toLowerCase() !== target.title.toLowerCase() ||
      form.level !== target.level ||
      form.employmentType !== target.employmentType);

  const save = (event: FormEvent) => {
    event.preventDefault();
    void run('save', () => api.saveTarget(form));
  };
  const toggleArrangement = (value: Arrangement) =>
    setForm((f) => ({
      ...f,
      arrangements: f.arrangements.includes(value) ? f.arrangements.filter((a) => a !== value) : [...f.arrangements, value],
    }));
  const toggleTitle = (title: string) =>
    setChosen((c) => (c.includes(title) ? c.filter((t) => t !== title) : [...c, title]));

  if (target === undefined) return <><h1>Target role</h1>{error && <p className="error" role="alert">{error}</p>}</>;

  const choiceDirty = target !== null && !sameSet(chosen, target.chosenTitles);

  return (
    <>
      <h1>Target role</h1>
      <form className="card" onSubmit={save}>
        <h2>The job you want</h2>
        <div className="grid">
          <label className="field wide">
            <span>Job title</span>
            <input type="text" required minLength={2} maxLength={120} placeholder="For example: Data Analyst" value={form.title} onChange={(e) => setForm({ ...form, title: e.target.value })} />
          </label>
          <label className="field">
            <span>Experience level</span>
            <select value={form.level} onChange={(e) => setForm({ ...form, level: e.target.value as ExperienceLevel })}>
              {LEVELS.map(([value, label]) => <option key={value} value={value}>{label}</option>)}
            </select>
          </label>
          <label className="field">
            <span>Employment type</span>
            <select value={form.employmentType} onChange={(e) => setForm({ ...form, employmentType: e.target.value as EmploymentType })}>
              {TYPES.map(([value, label]) => <option key={value} value={value}>{label}</option>)}
            </select>
          </label>
          <fieldset className="field wide checks">
            <legend>Work arrangement (choose any)</legend>
            {ARRANGEMENTS.map(([value, label]) => (
              <label key={value}>
                <input type="checkbox" checked={form.arrangements.includes(value)} onChange={() => toggleArrangement(value)} /> {label}
              </label>
            ))}
          </fieldset>
          <label className="field wide">
            <span>US location (optional)</span>
            <input type="text" maxLength={120} placeholder="City and state, or leave empty for anywhere in the USA" value={form.location} onChange={(e) => setForm({ ...form, location: e.target.value })} />
          </label>
        </div>
        {roleChanged && target.suggestedTitles.length > 0 && (
          <p className="callout">Changing the title, level or employment type clears the alternate titles below, since they depend on them.</p>
        )}
        <div className="row spaced">
          <p className="fine">{!formValid ? 'A title and at least one work arrangement are required.' : formDirty ? 'Not saved yet.' : 'Saved.'}</p>
          <button type="submit" disabled={!formValid || !formDirty || busy !== undefined}>
            {target ? 'Save changes' : 'Save target'}
          </button>
        </div>
      </form>

      {target && (
        <section className="card">
          <h2>What this job is</h2>
          {summary ? (
            <>
              <p>{summary.summary}</p>
              <div className="two">
                <div>
                  <h3>Day to day</h3>
                  <ul>{summary.dayToDay.map((line) => <li key={line}>{line}</li>)}</ul>
                </div>
                <div>
                  <h3>What employers typically ask for</h3>
                  <ul>{summary.requirements.map((line) => <li key={line}>{line}</li>)}</ul>
                </div>
              </div>
              <p className="fine">General knowledge from the model about <strong>{summary.title}</strong> at your level, not taken from your listings. The Patterns page shows what the listings you hold actually ask for.</p>
            </>
          ) : (
            <>
              <p>A plain description of <strong>{target.title}</strong> at your level: what the work is day to day and what employers typically ask for. This sends your title, level and employment type to the model provider (about a cent).</p>
              {keyConfigured === false ? <p className="error">Add your API key in Setup first.</p> : (
                <button type="button" disabled={busy !== undefined || formDirty} onClick={() => void describe()}>
                  {busy === 'describe' ? 'Writing…' : 'Describe this role'}
                </button>
              )}
            </>
          )}
        </section>
      )}

      {target && (
        <section className="card">
          <h2>Other titles this job goes by</h2>
          {target.suggestedTitles.length === 0 ? (
            <>
              <p>
                Employers post the same job under different names. Find the ones used for <strong>{target.title}</strong>,
                then choose which to include in your search. This sends your title, level and employment type to the
                model provider.
              </p>
              {keyConfigured === false ? (
                <>
                  <p className="error">Add your API key in Setup first.</p>
                  <button type="button" onClick={() => go('setup')}>Go to Setup</button>
                </>
              ) : (
                <button type="button" disabled={busy !== undefined || formDirty} onClick={() => void run('discover', () => api.discoverTitles({}))}>
                  {busy === 'discover' ? 'Finding titles…' : 'Find alternate titles'}
                </button>
              )}
              {formDirty && <p className="fine">Save your changes above first.</p>}
            </>
          ) : (
            <>
              <p>
                Tick the titles to pursue. Your search will cover <strong>{target.title}</strong> plus the ones you choose.
              </p>
              <ul className="titles">
                <li className="title fixed">
                  <input type="checkbox" checked disabled aria-label={`${target.title} (your target, always included)`} />
                  <div>
                    <div className="name">{target.title} <span className="badge">Your target</span></div>
                    <p className="fine">Always included.</p>
                  </div>
                </li>
                {target.suggestedTitles.map((s) => (
                  <li key={s.title} className="title">
                    <input id={`title-${s.title}`} type="checkbox" checked={chosen.includes(s.title)} onChange={() => toggleTitle(s.title)} />
                    <div>
                      <label htmlFor={`title-${s.title}`} className="name">{s.title}</label>
                      <p>{s.description}</p>
                      <dl className="facts">
                        <div><dt>Typical seniority</dt><dd>{s.typicalSeniority}</dd></div>
                        <div><dt>How it differs</dt><dd>{s.differenceFromTarget}</dd></div>
                      </dl>
                    </div>
                  </li>
                ))}
              </ul>
              <div className="row spaced">
                <p className={choiceDirty ? 'fine' : 'ok'}>
                  {choiceDirty
                    ? `${chosen.length} selected, not saved yet.`
                    : `Saved: your target plus ${target.chosenTitles.length} other ${target.chosenTitles.length === 1 ? 'title' : 'titles'}.`}
                </p>
                <button type="button" disabled={!choiceDirty || busy !== undefined} onClick={() => void run('choose', () => api.chooseTitles({ titles: chosen }))}>
                  Save chosen titles
                </button>
              </div>
            </>
          )}
          {error && <p className="error" role="alert">{error}</p>}
        </section>
      )}
      {!target && error && <p className="error" role="alert">{error}</p>}
    </>
  );
}
