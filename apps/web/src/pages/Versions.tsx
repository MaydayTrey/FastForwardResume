import { useEffect, useState } from 'react';
import type { FormEvent } from 'react';
import type { Resume, ResumeVersion } from '@ffr/contract';
import { api } from '../api.ts';
import { message, when } from '../util.ts';

/** RR-26: keep named versions of the real resume. Shown on the Resume page. */
export function VersionsCard({ resume }: { resume: Resume | null }) {
  const [versions, setVersions] = useState<ResumeVersion[]>();
  const [name, setName] = useState('');
  const [milestone, setMilestone] = useState('');
  const [open, setOpen] = useState<string>();
  const [draft, setDraft] = useState<ResumeVersion>();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string>();

  const load = () =>
    api
      .listResumeVersions({})
      .then((r) => setVersions(r.versions))
      .catch((err) => setError(message(err)));
  useEffect(() => void load(), []);

  const run = async (action: () => Promise<unknown>) => {
    setError(undefined);
    setBusy(true);
    try {
      await action();
      await load();
    } catch (err) {
      setError(message(err));
    } finally {
      setBusy(false);
    }
  };

  const create = (event: FormEvent) => {
    event.preventDefault();
    if (!resume) return;
    void run(async () => {
      await api.createResumeVersion({ resumeId: resume.id, name, milestone });
      setName('');
      setMilestone('');
    });
  };

  const toggle = (version: ResumeVersion) => {
    setOpen(open === version.id ? undefined : version.id);
    setDraft(version);
  };

  const canCreate = resume !== null && resume.textConfirmedAt !== null;
  const changed = (v: ResumeVersion) =>
    draft !== undefined && (draft.name !== v.name || draft.milestone !== v.milestone || draft.text !== v.text);

  return (
    <section className="card">
      <h2>
        Resume versions <span className="count">{versions?.length ?? 0}</span>
      </h2>
      <p>
        Save the confirmed text as a named version. When you log an application you choose the version you sent, and an
        exact copy is kept with it.
      </p>
      {canCreate ? (
        <form className="grid" onSubmit={create}>
          <label className="field">
            <span>Version name</span>
            <input type="text" required maxLength={80} placeholder="For example: Base resume" value={name} onChange={(e) => setName(e.target.value)} />
          </label>
          <label className="field">
            <span>Milestone it marks (optional)</span>
            <input type="text" maxLength={160} placeholder="For example: After the SQL certificate" value={milestone} onChange={(e) => setMilestone(e.target.value)} />
          </label>
          <div className="field wide">
            <button type="submit" disabled={busy || name.trim() === ''}>
              Save “{resume.fileName}” as a version
            </button>
          </div>
        </form>
      ) : (
        <p className="fine">{resume ? 'Confirm the extracted text above to save it as a version.' : 'Upload a resume to save your first version.'}</p>
      )}
      {error && <p className="error" role="alert">{error}</p>}

      {versions && versions.length > 0 && (
        <ul className="plain versions">
          {versions.map((v) => (
            <li key={v.id}>
              <div className="row spaced">
                <div>
                  <strong>{v.name}</strong>
                  <p className="fine">
                    From {v.fileName}, saved {when(v.createdAt)}
                    {v.updatedAt !== v.createdAt && `, edited ${when(v.updatedAt)}`}
                    {v.milestone && ` · ${v.milestone}`}
                  </p>
                </div>
                <button type="button" className="secondary" aria-expanded={open === v.id} onClick={() => toggle(v)}>
                  {open === v.id ? 'Close' : 'View or edit'}
                </button>
              </div>
              {open === v.id && draft && (
                <div className="grid detail">
                  <label className="field">
                    <span>Version name</span>
                    <input type="text" maxLength={80} value={draft.name} onChange={(e) => setDraft({ ...draft, name: e.target.value })} />
                  </label>
                  <label className="field">
                    <span>Milestone</span>
                    <input type="text" maxLength={160} value={draft.milestone} onChange={(e) => setDraft({ ...draft, milestone: e.target.value })} />
                  </label>
                  <label className="field wide">
                    <span>Resume text</span>
                    <textarea className="mono" rows={14} spellCheck={false} value={draft.text} onChange={(e) => setDraft({ ...draft, text: e.target.value })} />
                  </label>
                  <div className="field wide row spaced">
                    <p className="fine">Changes apply to future applications. Copies already sent stay as they were.</p>
                    <button
                      type="button"
                      disabled={busy || !changed(v)}
                      onClick={() => void run(() => api.updateResumeVersion({ id: v.id, name: draft.name, milestone: draft.milestone, text: draft.text }))}
                    >
                      Save changes
                    </button>
                  </div>
                </div>
              )}
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
