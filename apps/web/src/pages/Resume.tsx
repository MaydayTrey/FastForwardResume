import { useEffect, useRef, useState } from 'react';
import type { Resume } from '@ffr/contract';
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

      {resume !== undefined && <VersionsCard key={`${resume?.id}-${resume?.textConfirmedAt}`} resume={resume} />}
    </>
  );
}
