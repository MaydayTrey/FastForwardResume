import { useEffect, useRef, useState } from 'react';
import type { ParserView, Resume } from '@ffr/contract';
import { api } from '../api.ts';
import { fileToBase64, message, when } from '../util.ts';
import { VersionsCard } from './Versions.tsx';

const KINDS = { pdf: 'PDF', docx: 'Word document', text: 'Plain text' } as const;

export function ResumePage({ onNext }: { onNext: () => void }) {
  const [resume, setResume] = useState<Resume | null>();
  const [text, setText] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string>();
  const fileInput = useRef<HTMLInputElement>(null);

  const show = (r: Resume | null) => {
    setResume(r);
    setText(r?.extractedText ?? '');
  };

  useEffect(() => {
    api
      .getResume({})
      .then(({ resume: r }) => show(r))
      .catch((err) => setError(message(err)));
  }, []);

  const upload = async (file: File | undefined) => {
    if (!file) return;
    setError(undefined);
    setBusy(true);
    try {
      show(await api.uploadResume({ fileName: file.name, contentBase64: await fileToBase64(file) }));
    } catch (err) {
      setError(message(err));
    } finally {
      setBusy(false);
      if (fileInput.current) fileInput.current.value = '';
    }
  };

  const confirm = async () => {
    if (!resume) return;
    setError(undefined);
    setBusy(true);
    try {
      show(await api.confirmResumeText({ resumeId: resume.id, text }));
    } catch (err) {
      setError(message(err));
    } finally {
      setBusy(false);
    }
  };

  const changed = resume !== null && resume !== undefined && text !== resume.extractedText;
  const confirmed = resume?.textConfirmedAt && !changed;

  return (
    <>
      <h1>Resume</h1>
      <section className="card">
        <h2>{resume ? 'Replace your resume' : 'Upload your resume'}</h2>
        <p>
          PDF, Word (.docx) or plain text, up to 5 MB. The file is read on this computer and the original is kept in
          your data folder.
        </p>
        <p className="fine">
          Someone else’s resume? Don’t upload it over yours: choose <strong>Add a person…</strong> in the “Working for” menu at the top of the page, and they get their own resume, target role, listings and applications.
        </p>
        <input
          ref={fileInput}
          type="file"
          aria-label="Resume file"
          accept=".pdf,.docx,.txt,.md,application/pdf,text/plain"
          disabled={busy}
          onChange={(e) => void upload(e.target.files?.[0])}
        />
        {busy && !resume && <p className="fine">Reading the file…</p>}
        {error && <p className="error" role="alert">{error}</p>}
      </section>

      {resume && (
        <section className="card">
          <h2>Check the extracted text</h2>
          <p>
            <strong>{resume.fileName}</strong> ({KINDS[resume.kind]}, uploaded {when(resume.createdAt)}). This is what
            was read from your file, and what a screening system would see. Fix anything that came out wrong, then
            confirm.
          </p>
          <label htmlFor="resume-text">Extracted text</label>
          <textarea id="resume-text" rows={22} value={text} spellCheck={false} onChange={(e) => setText(e.target.value)} />
          <div className="row spaced">
            {confirmed ? (
              <>
                <p className="ok">Confirmed {when(resume.textConfirmedAt!)}.</p>
                <button type="button" onClick={onNext}>
                  Continue to profile
                </button>
              </>
            ) : (
              <>
                <p className="fine">
                  {changed && resume.textConfirmedAt ? 'You have unsaved changes.' : 'Not confirmed yet.'}
                </p>
                <button type="button" disabled={busy || text.trim() === ''} onClick={() => void confirm()}>
                  {changed ? 'Save and confirm text' : 'Confirm text'}
                </button>
              </>
            )}
          </div>
        </section>
      )}

      {resume?.textConfirmedAt && <ParserCard key={`parse-${resume.id}-${resume.textConfirmedAt}`} resumeId={resume.id} />}

      {resume !== undefined && <VersionsCard key={`${resume?.id}-${resume?.textConfirmedAt}`} resume={resume} onUse={(r) => { show(r); window.scrollTo({ top: 0 }); }} />}
    </>
  );
}

const SEVERITY = { high: 'Likely to lose a field', medium: 'May be misread', low: 'Minor' } as const;

/** RR-14: what a parser recovers from the confirmed text, and what to fix. Worked out on this computer by rule. */
function ParserCard({ resumeId }: { resumeId: string }) {
  const [view, setView] = useState<ParserView>();
  const [error, setError] = useState<string>();
  useEffect(() => {
    api
      .getParserView({ resumeId })
      .then(setView)
      .catch((err) => setError(message(err)));
  }, [resumeId]);
  if (error) return <section className="card"><h2>What a parser recovers</h2><p className="error" role="alert">{error}</p></section>;
  if (!view) return null;
  const found = (value: string) => value || <span className="error">Not found</span>;
  return (
    <section className="card">
      <h2>What a parser recovers</h2>
      <p className="fine">
        Screening systems read a resume as plain text, top to bottom, and find fields by pattern. This is what that
        reading recovers from your confirmed text ({view.words.toLocaleString()} words). It is worked out on this computer by rule; nothing is sent.
      </p>

      <h3>Layout problems {view.problems.length > 0 && <span className="count">{view.problems.length}</span>}</h3>
      {view.problems.length === 0 ? (
        <p className="ok">None found. The text reads cleanly from top to bottom.</p>
      ) : (
        <ul className="problems">
          {view.problems.map((p) => (
            <li key={p.id} className={`sev-${p.severity}`}>
              <p><span className="sev">{SEVERITY[p.severity]}</span>{p.problem}</p>
              <p className="fine"><strong>Fix:</strong> {p.fix}</p>
            </li>
          ))}
        </ul>
      )}

      <h3>Contact details</h3>
      <dl className="facts">
        <div><dt>Name</dt><dd>{found(view.contact.name)}</dd></div>
        <div><dt>Email</dt><dd>{found(view.contact.email)}</dd></div>
        <div><dt>Phone</dt><dd>{found(view.contact.phone)}</dd></div>
        <div><dt>Location</dt><dd>{found(view.contact.location)}</dd></div>
        <div><dt>Links</dt><dd>{view.contact.links.length > 0 ? view.contact.links.join(', ') : <span className="fine">None found</span>}</dd></div>
      </dl>

      <h3>Sections</h3>
      {view.sections.length === 0 ? (
        <p className="fine">No section headings were recognised.</p>
      ) : (
        <table className="data">
          <thead><tr><th scope="col">Heading</th><th scope="col">Read as</th><th scope="col">Line</th><th scope="col">Words</th></tr></thead>
          <tbody>
            {view.sections.map((s) => (
              <tr key={s.line}><th scope="row">{s.heading}</th><td>{s.kind === 'other' ? 'Other' : s.kind[0]!.toUpperCase() + s.kind.slice(1)}</td><td>{s.line}</td><td>{s.words}</td></tr>
            ))}
          </tbody>
        </table>
      )}
      {view.missingSections.length > 0 && <p className="fine">No heading found for: {view.missingSections.join(', ')}.</p>}

      <h3>Dates</h3>
      {view.dates.length === 0 ? (
        <p className="fine">No dates were found.</p>
      ) : (
        <ul className="plain">
          {view.dates.map((d, i) => <li key={i}>{d.text} <span className="fine">· line {d.line}{d.section && ` · under ${d.section}`}</span></li>)}
        </ul>
      )}
    </section>
  );
}
