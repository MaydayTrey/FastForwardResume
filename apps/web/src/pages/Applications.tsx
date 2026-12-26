import { useEffect, useMemo, useState } from 'react';
import type { FormEvent } from 'react';
import type { Application, ApplicationInput, CompanySummary, FollowUps, ResumeSnapshot, ResumeVersion, Stage, TrackerSettings } from '@ffr/contract';
import type { Go } from '../App.tsx';
import { api } from '../api.ts';
import { day, message, today, when } from '../util.ts';
import { ARRANGEMENT_LABELS, entries, LATER_STAGES, LEVEL_LABELS, SOURCE_LABELS, STAGE_LABELS, TYPE_LABELS } from './trackerLabels.ts';

const blank = (versionId: string): ApplicationInput => ({
  companyName: '',
  positionTitle: '',
  titleFamily: '',
  level: 'entry',
  employmentType: 'full_time',
  arrangement: 'remote',
  link: '',
  source: 'company_site',
  appliedOn: today(),
  resumeVersionId: versionId,
  notes: '',
});

const STATUS_ORDER: Stage[] = ['applied', 'assessment', 'interview', 'follow_up', 'offer', 'rejected', 'ghosted', 'withdrawn'];

function StatusBadge({ stage }: { stage: Stage }) {
  return <span className={`status status-${stage}`}>{STAGE_LABELS[stage]}</span>;
}

/**
 * RR-27: the form that logs one application. It is also used to correct one:
 * then no versions are passed, because the resume sent cannot be changed.
 */
function ApplicationForm(props: {
  title: string;
  initial: ApplicationInput;
  versions?: ResumeVersion[];
  companies: CompanySummary[];
  submitLabel: string;
  hint: string;
  onSubmit: (form: ApplicationInput) => Promise<void>;
  onCancel?: () => void;
}) {
  const { title, initial, versions, companies, submitLabel, hint, onSubmit, onCancel } = props;
  const [form, setForm] = useState<ApplicationInput>(initial);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string>();
  const set = <K extends keyof ApplicationInput>(key: K, value: ApplicationInput[K]) => setForm((f) => ({ ...f, [key]: value }));

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    setError(undefined);
    setBusy(true);
    try {
      await onSubmit(form);
    } catch (err) {
      setError(message(err));
    } finally {
      setBusy(false);
    }
  };

  return (
    <form className={versions ? 'card' : 'edit'} onSubmit={(e) => void submit(e)}>
      {versions ? <h2>{title}</h2> : <h3>{title}</h3>}
      <div className="grid">
        <label className="field">
          <span>Company</span>
          <input type="text" required maxLength={160} list="known-companies" value={form.companyName} onChange={(e) => set('companyName', e.target.value)} />
          <datalist id="known-companies">
            {companies.map((c) => <option key={c.id} value={c.name} />)}
          </datalist>
        </label>
        <label className="field">
          <span>Position title</span>
          <input type="text" required minLength={2} maxLength={160} value={form.positionTitle} onChange={(e) => set('positionTitle', e.target.value)} />
        </label>
        <label className="field">
          <span>Level</span>
          <select value={form.level} onChange={(e) => set('level', e.target.value as ApplicationInput['level'])}>
            {entries(LEVEL_LABELS).map(([v, l]) => <option key={v} value={v}>{l}</option>)}
          </select>
        </label>
        <label className="field">
          <span>Employment type</span>
          <select value={form.employmentType} onChange={(e) => set('employmentType', e.target.value as ApplicationInput['employmentType'])}>
            {entries(TYPE_LABELS).map(([v, l]) => <option key={v} value={v}>{l}</option>)}
          </select>
        </label>
        <label className="field">
          <span>Work arrangement</span>
          <select value={form.arrangement} onChange={(e) => set('arrangement', e.target.value as ApplicationInput['arrangement'])}>
            {entries(ARRANGEMENT_LABELS).map(([v, l]) => <option key={v} value={v}>{l}</option>)}
          </select>
        </label>
        <label className="field">
          <span>Title family (optional)</span>
          <input type="text" maxLength={160} placeholder="Worked out from the title if left empty" value={form.titleFamily} onChange={(e) => set('titleFamily', e.target.value)} />
        </label>
        <label className="field">
          <span>Date applied</span>
          <input type="date" required max={today()} value={form.appliedOn} onChange={(e) => set('appliedOn', e.target.value)} />
        </label>
        <label className="field">
          <span>Where you found it</span>
          <select value={form.source} onChange={(e) => set('source', e.target.value as ApplicationInput['source'])}>
            {entries(SOURCE_LABELS).map(([v, l]) => <option key={v} value={v}>{l}</option>)}
          </select>
        </label>
        <label className="field wide">
          <span>Link to the listing (optional)</span>
          <input type="url" maxLength={600} placeholder="https://" value={form.link} onChange={(e) => set('link', e.target.value)} />
        </label>
        {versions && (
          <label className="field wide">
            <span>Resume version sent</span>
            <select value={form.resumeVersionId} onChange={(e) => set('resumeVersionId', e.target.value)}>
              {versions.map((v) => <option key={v.id} value={v.id}>{v.name} ({v.fileName})</option>)}
            </select>
          </label>
        )}
        <label className="field wide">
          <span>Notes (optional)</span>
          <textarea rows={2} maxLength={600} value={form.notes} onChange={(e) => set('notes', e.target.value)} />
        </label>
      </div>
      {error && <p className="error" role="alert">{error}</p>}
      <div className="row spaced">
        <p className="fine">{hint}</p>
        <div className="row">
          {onCancel && <button type="button" className="secondary" onClick={onCancel}>Cancel</button>}
          <button type="submit" disabled={busy}>{submitLabel}</button>
        </div>
      </div>
    </form>
  );
}

/** RR-28 and RR-38: one application's dated stages and the resume that was sent. */
function ApplicationDetail({ application, companies, onChange }: { application: Application; companies: CompanySummary[]; onChange: () => Promise<void> }) {
  const [editing, setEditing] = useState(false);
  const [stage, setStage] = useState<Exclude<Stage, 'applied'>>('interview');
  const [occurredOn, setOccurredOn] = useState(today());
  const [note, setNote] = useState('');
  const [snapshot, setSnapshot] = useState<ResumeSnapshot>();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string>();

  const run = async (action: () => Promise<unknown>) => {
    setError(undefined);
    setBusy(true);
    try {
      await action();
    } catch (err) {
      setError(message(err));
    } finally {
      setBusy(false);
    }
  };

  const add = (event: FormEvent) => {
    event.preventDefault();
    void run(async () => {
      await api.addStage({ applicationId: application.id, stage, occurredOn, note });
      setNote('');
      await onChange();
    });
  };

  const remove = () => {
    if (!window.confirm(`Delete the application to ${application.company.name} for ${application.position.title}? Its stages and the stored copy of the resume are deleted too. This cannot be undone.`)) return;
    void run(async () => {
      await api.deleteApplication({ applicationId: application.id });
      await onChange();
    });
  };

  if (editing) {
    return (
      <div className="detail">
        <ApplicationForm
          title="Edit details"
          initial={{
            companyName: application.company.name,
            positionTitle: application.position.title,
            titleFamily: application.position.titleFamily,
            level: application.position.level,
            employmentType: application.position.employmentType,
            arrangement: application.position.arrangement,
            link: application.link,
            source: application.source,
            appliedOn: application.appliedOn,
            resumeVersionId: application.resume.versionId,
            notes: application.notes,
          }}
          companies={companies}
          submitLabel="Save changes"
          hint="The resume sent stays as it was recorded. A changed title family applies to every application for this position."
          onCancel={() => setEditing(false)}
          onSubmit={async ({ resumeVersionId: _version, ...fields }) => {
            await api.updateApplication({ ...fields, applicationId: application.id });
            setEditing(false);
            await onChange();
          }}
        />
      </div>
    );
  }

  return (
    <div className="detail">
      <dl className="facts">
        <div><dt>Position</dt><dd>{LEVEL_LABELS[application.position.level]} · {TYPE_LABELS[application.position.employmentType]} · {ARRANGEMENT_LABELS[application.position.arrangement]} · family “{application.position.titleFamily}”</dd></div>
        <div><dt>Found through</dt><dd>{SOURCE_LABELS[application.source]}</dd></div>
        {application.link && (
          <div><dt>Listing</dt><dd><a href={application.link} target="_blank" rel="noreferrer noopener">{application.link}</a></dd></div>
        )}
        {application.notes && <div><dt>Notes</dt><dd>{application.notes}</dd></div>}
      </dl>

      <h3>Stages</h3>
      <ol className="timeline">
        {application.stages.map((s, i) => (
          <li key={s.id ?? `auto-${i}`}>
            <span className="date">{day(s.occurredOn)}</span>
            <StatusBadge stage={s.stage} />
            <span className="fine">
              {s.automatic ? 'Marked automatically: no answer recorded since the stage above.' : s.note}
            </span>
            {s.id && s.stage !== 'applied' && (
              <button type="button" className="link danger" disabled={busy} aria-label={`Remove ${STAGE_LABELS[s.stage]} on ${day(s.occurredOn)}`} onClick={() => void run(async () => { await api.removeStage({ applicationId: application.id, stageId: s.id! }); await onChange(); })}>
                Remove
              </button>
            )}
          </li>
        ))}
      </ol>
      <form className="line" onSubmit={add}>
        <label className="field">
          <span>Add a stage</span>
          <select value={stage} onChange={(e) => setStage(e.target.value as Exclude<Stage, 'applied'>)}>
            {LATER_STAGES.map((s) => <option key={s} value={s}>{STAGE_LABELS[s]}</option>)}
          </select>
        </label>
        <label className="field">
          <span>Date</span>
          <input type="date" required min={application.appliedOn} max={today()} value={occurredOn} onChange={(e) => setOccurredOn(e.target.value)} />
        </label>
        <label className="field grow">
          <span>Note (optional)</span>
          <input type="text" maxLength={300} value={note} onChange={(e) => setNote(e.target.value)} />
        </label>
        <button type="submit" disabled={busy}>Add stage</button>
      </form>
      {error && <p className="error" role="alert">{error}</p>}

      <h3>Resume sent</h3>
      <p>
        <strong>{application.resume.versionName}</strong> ({application.resume.fileName}).{' '}
        {!snapshot && (
          <button type="button" className="link" disabled={busy} onClick={() => void run(async () => setSnapshot(await api.getResumeSnapshot({ applicationId: application.id })))}>
            Show the exact copy
          </button>
        )}
      </p>
      {snapshot && (
        <>
          <p className="fine">
            Copied {when(snapshot.takenAt)}. It does not change when the version is edited. File kept at <code>{snapshot.fileStoredAt}</code>
          </p>
          <textarea className="mono" rows={12} readOnly aria-label="Resume text as sent" value={snapshot.text} />
        </>
      )}
      <p className="end">
        <button type="button" className="link" disabled={busy} onClick={() => setEditing(true)}>Edit details</button>
        <button type="button" className="link danger" disabled={busy} onClick={remove}>Delete this application</button>
      </p>
    </div>
  );
}

export function ApplicationsPage({ go }: { go: Go }) {
  const [applications, setApplications] = useState<Application[]>();
  const [companies, setCompanies] = useState<CompanySummary[]>([]);
  const [versions, setVersions] = useState<ResumeVersion[]>([]);
  const [settings, setSettings] = useState<TrackerSettings>();
  const [days, setDays] = useState('');
  const [remindDays, setRemindDays] = useState('');
  const [followUps, setFollowUps] = useState<FollowUps>();
  const [logging, setLogging] = useState(false);
  const [open, setOpen] = useState<string>();
  const [merge, setMerge] = useState({ fromId: '', intoId: '' });
  const [error, setError] = useState<string>();
  const [notice, setNotice] = useState<string>();
  const [importVersion, setImportVersion] = useState('');
  const [imported, setImported] = useState<{ added: number; skipped: number; errors: { row: number; message: string }[] }>();

  const load = async () => {
    try {
      const [a, c, v, s, f] = await Promise.all([
        api.listApplications({}),
        api.listCompanies({}),
        api.listResumeVersions({}),
        api.getTrackerSettings({}),
        api.getFollowUps({}),
      ]);
      setFollowUps(f);
      setRemindDays((d) => (d === '' ? String(s.followUpAfterDays) : d));
      setApplications(a.applications);
      setCompanies(c.companies);
      setVersions(v.versions);
      setSettings(s);
      setDays((d) => (d === '' ? String(s.ghostAfterDays) : d));
    } catch (err) {
      setError(message(err));
    }
  };
  useEffect(() => void load(), []);

  // RR-36: organised by company, then position. Companies with the latest activity come first.
  const groups = useMemo(() => {
    const byCompany = new Map<string, { name: string; latest: string; positions: Map<string, { title: string; items: Application[] }> }>();
    for (const a of applications ?? []) {
      const company = byCompany.get(a.company.id) ?? { name: a.company.name, latest: '', positions: new Map() };
      const position = company.positions.get(a.position.id) ?? { title: a.position.title, items: [] };
      position.items.push(a);
      company.positions.set(a.position.id, position);
      if (a.appliedOn > company.latest) company.latest = a.appliedOn;
      byCompany.set(a.company.id, company);
    }
    return [...byCompany.entries()].sort((x, y) => y[1].latest.localeCompare(x[1].latest) || x[1].name.localeCompare(y[1].name));
  }, [applications]);

  const counts = useMemo(() => {
    const tally = new Map<Stage, number>();
    for (const a of applications ?? []) tally.set(a.status, (tally.get(a.status) ?? 0) + 1);
    return STATUS_ORDER.filter((s) => tally.has(s)).map((s) => [s, tally.get(s)!] as const);
  }, [applications]);

  if (applications === undefined) return <><h1>Applications</h1>{error && <p className="error" role="alert">{error}</p>}</>;

  if (versions.length === 0) {
    return (
      <>
        <h1>Applications</h1>
        <section className="card">
          <h2>Save a resume version first</h2>
          <p>Each application records the resume you sent. Upload your resume, confirm its text and save it as a named version, then come back to log applications.</p>
          <button type="button" onClick={() => go('resume')}>Go to Resume</button>
        </section>
      </>
    );
  }

  const saveDays = async (event: FormEvent) => {
    event.preventDefault();
    setError(undefined);
    try {
      const saved = await api.saveTrackerSettings({ ghostAfterDays: Number(days), followUpAfterDays: Number(remindDays) });
      setDays(String(saved.ghostAfterDays));
      setRemindDays(String(saved.followUpAfterDays));
      await load();
      setNotice(`Saved: a follow-up is suggested after ${saved.followUpAfterDays} days without an answer, and an application counts as ghosted after ${saved.ghostAfterDays}.`);
    } catch (err) {
      setError(message(err));
    }
  };

  const doMerge = async (event: FormEvent) => {
    event.preventDefault();
    const from = companies.find((c) => c.id === merge.fromId);
    const into = companies.find((c) => c.id === merge.intoId);
    if (!from || !into) return;
    if (!window.confirm(`Move every application from “${from.name}” into “${into.name}” and remove “${from.name}”? This cannot be undone.`)) return;
    setError(undefined);
    try {
      await api.mergeCompanies(merge);
      setMerge({ fromId: '', intoId: '' });
      await load();
      setNotice(`“${from.name}” was merged into “${into.name}”.`);
    } catch (err) {
      setError(message(err));
    }
  };

  const showForm = logging || applications.length === 0;
  const daysValid =
    /^\d+$/.test(days) && Number(days) >= 7 && Number(days) <= 180 && /^\d+$/.test(remindDays) && Number(remindDays) >= 3 && Number(remindDays) <= 60;
  const settingsChanged = Number(days) !== settings?.ghostAfterDays || Number(remindDays) !== settings?.followUpAfterDays;

  const followedUp = async (applicationId: string) => {
    setError(undefined);
    try {
      await api.addStage({ applicationId, stage: 'follow_up', occurredOn: today(), note: '' });
      await load();
      setNotice('Follow-up logged.');
    } catch (err) {
      setError(message(err));
    }
  };

  // RR-32: the tracker as a CSV file. Made and read on this computer.
  const exportCsv = async () => {
    setError(undefined);
    try {
      const { csv, fileName, count } = await api.exportApplications({});
      const link = document.createElement('a');
      // The mark at the start tells spreadsheets the file is UTF-8.
      link.href = URL.createObjectURL(new Blob(['\uFEFF', csv], { type: 'text/csv;charset=utf-8' }));
      link.download = fileName;
      link.click();
      URL.revokeObjectURL(link.href);
      setNotice(`Saved ${count} application${count === 1 ? '' : 's'} to ${fileName}.`);
    } catch (err) {
      setError(message(err));
    }
  };
  const importCsv = async (file: File | undefined) => {
    if (!file) return;
    setError(undefined);
    setNotice(undefined);
    setImported(undefined);
    try {
      const versionId = importVersion || versions[0]?.id;
      if (!versionId) throw new Error('Create a resume version first, on the Resume page: every application records the resume that was sent.');
      const result = await api.importApplications({ csv: await file.text(), resumeVersionId: versionId });
      setImported(result);
      await load();
    } catch (err) {
      setError(message(err));
    }
  };

  return (
    <>
      <div className="row spaced head">
        <h1>Applications</h1>
        {!showForm && <button type="button" onClick={() => setLogging(true)}>Log an application</button>}
      </div>
      {notice && <p className="ok" role="status">{notice}</p>}
      {error && <p className="error" role="alert">{error}</p>}
      {!logging && (
        <details className="card csv">
          <summary>Export or import as a spreadsheet file (CSV)</summary>
          <p className="fine">One row for each application, with the stages it reached in one cell. The file is made and read on this computer. Columns: company, position, level, employment_type, arrangement, source, applied_on, link, resume_version, notes, stages.</p>
          <div className="line">
            <button type="button" className="secondary" disabled={!applications || applications.length === 0} onClick={() => void exportCsv()}>Export applications</button>
            <label className="field">
              <span>Resume for imported rows that name none</span>
              <select value={importVersion || versions[0]?.id || ''} onChange={(e) => setImportVersion(e.target.value)} disabled={versions.length === 0}>
                {versions.length === 0 && <option value="">No resume version yet</option>}
                {versions.map((v) => <option key={v.id} value={v.id}>{v.name} ({v.fileName})</option>)}
              </select>
            </label>
            <label className="field">
              <span>Import a CSV file</span>
              <input type="file" accept=".csv,text/csv" disabled={versions.length === 0} onChange={(e) => { void importCsv(e.target.files?.[0]); e.target.value = ''; }} />
            </label>
          </div>
          {imported && (
            <div className="callout" role="status">
              <p>Added {imported.added}. Skipped {imported.skipped} already held (same company, position and date).{imported.errors.length > 0 && ` ${imported.errors.length} row${imported.errors.length === 1 ? '' : 's'} had a problem:`}</p>
              {imported.errors.length > 0 && <ul>{imported.errors.map((e, i) => <li key={i}>Line {e.row}: {e.message}</li>)}</ul>}
            </div>
          )}
        </details>
      )}

      {showForm && (
        <ApplicationForm
          key={applications.length}
          title="Log an application"
          initial={blank(versions[0]!.id)}
          versions={versions}
          companies={companies}
          submitLabel="Log application"
          hint="An exact copy of the chosen resume version is stored with the application."
          onCancel={applications.length > 0 ? () => setLogging(false) : undefined}
          onSubmit={async (form) => {
            await api.logApplication(form);
            setLogging(false);
            setNotice('Application logged.');
            await load();
          }}
        />
      )}

      {followUps && followUps.due.length > 0 && (
        <section className="card due">
          <h2>Follow-ups due <span className="count">{followUps.due.length}</span></h2>
          <p className="fine">No answer for {followUps.followUpAfterDays} days or more. Send a short note, then log it here; the wait starts again.</p>
          <ul className="plain">
            {followUps.due.map((d) => (
              <li key={d.application.id} className="row spaced">
                <div>
                  <strong>{d.application.company.name}</strong>, {d.application.position.title}
                  <p className="fine">
                    {d.daysWaiting} days since {STAGE_LABELS[d.application.status].toLowerCase()} on {day(d.waitingSince)}. Counts as ghosted on {day(d.ghostsOn)}.
                  </p>
                </div>
                <button type="button" className="secondary" aria-label={`Log a follow-up today for ${d.application.company.name}, ${d.application.position.title}`} onClick={() => void followedUp(d.application.id)}>
                  I followed up today
                </button>
              </li>
            ))}
          </ul>
        </section>
      )}

      {applications.length > 0 && (
        <>
          <p className="tally" aria-label="Applications by current status">
            <strong>{applications.length}</strong> {applications.length === 1 ? 'application' : 'applications'} at{' '}
            <strong>{companies.length}</strong> {companies.length === 1 ? 'company' : 'companies'}
            {counts.map(([stage, n]) => (
              <span key={stage} className={`status status-${stage}`}>{n} {STAGE_LABELS[stage].toLowerCase()}</span>
            ))}
          </p>

          {groups.map(([companyId, company]) => (
            <section key={companyId} className="card company">
              <h2>{company.name} <span className="count">{[...company.positions.values()].reduce((n, p) => n + p.items.length, 0)}</span></h2>
              {[...company.positions.entries()].map(([positionId, position]) => (
                <div key={positionId} className="position">
                  <h3>{position.title}</h3>
                  <ul className="plain">
                    {position.items.map((a) => (
                      <li key={a.id} className="application">
                        <button type="button" className="summary" aria-expanded={open === a.id} onClick={() => setOpen(open === a.id ? undefined : a.id)}>
                          <StatusBadge stage={a.status} />
                          <span>Applied {day(a.appliedOn)}</span>
                          <span className="fine">
                            {a.status !== 'applied' && `${STAGE_LABELS[a.status]} since ${day(a.statusSince)} · `}
                            {a.resume.versionName}
                          </span>
                          <span className="chevron" aria-hidden="true">{open === a.id ? '▾' : '▸'}</span>
                        </button>
                        {open === a.id && <ApplicationDetail application={a} companies={companies} onChange={load} />}
                      </li>
                    ))}
                  </ul>
                </div>
              ))}
            </section>
          ))}

          <section className="card">
            <h2>Tracker settings</h2>
            <form className="line" onSubmit={(e) => void saveDays(e)}>
              <label className="field grow">
                <span>Suggest a follow-up after this many days without an answer (3 to 60)</span>
                <input type="number" min={3} max={60} required value={remindDays} onChange={(e) => setRemindDays(e.target.value)} />
              </label>
              <label className="field grow">
                <span>Count as ghosted after this many days (7 to 180)</span>
                <input type="number" min={7} max={180} required value={days} onChange={(e) => setDays(e.target.value)} />
              </label>
              <button type="submit" disabled={!daysValid || !settingsChanged}>Save</button>
            </form>
            {companies.length > 1 && (
              <>
                <h3>Merge two companies</h3>
                <p className="fine">Different spellings of one name are combined for you. Use this when two names are the same employer, such as after a rebrand.</p>
                <form className="line" onSubmit={(e) => void doMerge(e)}>
                  <label className="field grow">
                    <span>Move everything from</span>
                    <select value={merge.fromId} onChange={(e) => setMerge({ ...merge, fromId: e.target.value })}>
                      <option value="">Choose a company</option>
                      {companies.map((c) => <option key={c.id} value={c.id}>{c.name} ({c.applicationCount})</option>)}
                    </select>
                  </label>
                  <label className="field grow">
                    <span>Into</span>
                    <select value={merge.intoId} onChange={(e) => setMerge({ ...merge, intoId: e.target.value })}>
                      <option value="">Choose a company</option>
                      {companies.filter((c) => c.id !== merge.fromId).map((c) => <option key={c.id} value={c.id}>{c.name} ({c.applicationCount})</option>)}
                    </select>
                  </label>
                  <button type="submit" className="secondary" disabled={!merge.fromId || !merge.intoId}>Merge</button>
                </form>
              </>
            )}
          </section>
        </>
      )}
    </>
  );
}
