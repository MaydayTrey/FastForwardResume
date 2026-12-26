import { useState } from 'react';
import type { FixMode, GapAnalysis, Objection } from '@ffr/contract';
import { api } from '../api.ts';
import { message } from '../util.ts';

const KINDS: Record<Objection['kind'], { label: string; note: string }> = {
  reword: { label: 'Reword', note: 'Changing the words would answer it. No hours.' },
  evidence: { label: 'Add a figure', note: 'The work is on your resume; a result only you know is missing. No hours.' },
  new_work: { label: 'Needs new work', note: 'Nothing on your resume answers it yet. The additions below are aimed at it.' },
};
const MODES: Record<FixMode, string> = { mine: 'Your words', suggested: 'Suggested rewording', example: 'Invented example' };

/**
 * What the two readers held against the resume, sorted by what can be done
 * about each. Every one can be skipped. An answer is read into the resume when
 * the Roadmap's variants are read again; nothing here changes the real resume.
 */
export function FixFirst({ analysis, onChange }: { analysis: GapAnalysis; onChange: (analysis: GapAnalysis) => void }) {
  const [drafts, setDrafts] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState<string>();
  const [error, setError] = useState<string>();
  const objections = analysis.objections;
  if (!objections) return null;

  const answer = async (o: Objection, mode: FixMode | 'skip') => {
    setError(undefined);
    setBusy(o.id);
    try {
      onChange((await api.answerObjection({ objectionId: o.id, mode, ...(mode === 'mine' ? { text: drafts[o.id] ?? '' } : {}) })).analysis);
    } catch (err) {
      setError(message(err));
    } finally {
      setBusy(undefined);
    }
  };
  const fixable = objections.items.filter((o) => o.kind !== 'new_work');
  const answered = fixable.filter((o) => o.choice).length;
  const invented = objections.items.filter((o) => o.choice?.mode === 'example').length;

  return (
    <section className="card">
      <h2>Fix first <span className="count">{objections.items.length}</span></h2>
      <p className="fine">
        What the two readers held against your resume, sorted by what you can do about each. Answer the ones you want and skip the rest: a skipped one stands, and the readers will hold it against every roadmap.
        Your answers are read into the resume when the <a href="#roadmap">Roadmap</a> has the readers read each variant again. Nothing here changes your real resume.
      </p>
      {objections.items.length === 0 && <p>The readers held nothing against it.</p>}
      {error && <p className="error" role="alert">{error}</p>}
      <ol className="fixes">
        {objections.items.map((o) => (
          <li key={o.id} className={`fix kind-${o.kind} ${o.choice ? 'answered' : ''}`}>
            <p className="addition-top">
              <span className="badge" title={KINDS[o.kind].note}>{KINDS[o.kind].label}</span>
              {o.choice ? <span className={`status ${o.choice.mode === 'example' ? 'invented' : 'verdict-advance'}`}>{MODES[o.choice.mode]}</span> : o.kind !== 'new_work' && <span className="fine">Skipped: it stands</span>}
            </p>
            <h3>{o.point}</h3>
            {o.quote && <p className="fine">{o.kind === 'reword' ? 'This whole sentence on your resume would be replaced' : 'Your line would go under this one on your resume'}: “{o.quote}”</p>}
            {o.kind === 'new_work' ? (
              <p className="fine">{KINDS.new_work.note}</p>
            ) : o.choice ? (
              <>
                <blockquote className={o.choice.mode === 'example' ? 'invented' : ''}>{o.choice.text}</blockquote>
                {o.choice.mode === 'example' && <p className="fine"><strong>Invented, not yours.</strong> Used only to see what the readers would say. Replace it with your real figure before it goes anywhere near a resume you send.</p>}
                <button type="button" className="link" disabled={busy !== undefined} onClick={() => void answer(o, 'skip')}>Undo: leave this one standing</button>
              </>
            ) : (
              <>
                {o.ask && <p>{o.ask}</p>}
                <div className="line">
                  <input
                    type="text"
                    maxLength={300}
                    aria-label={`Your own line for: ${o.point}`}
                    placeholder={o.kind === 'reword' ? 'The whole sentence as it should read, in your words' : 'A new line with your real figure'}
                    value={drafts[o.id] ?? ''}
                    onChange={(e) => setDrafts({ ...drafts, [o.id]: e.target.value })}
                  />
                  <button type="button" disabled={busy !== undefined || (drafts[o.id] ?? '').trim().length < 3} onClick={() => void answer(o, 'mine')}>Use my words</button>
                </div>
                <div className="row actions start">
                  {o.suggestion && <button type="button" className="secondary" disabled={busy !== undefined} title={o.suggestion} onClick={() => void answer(o, 'suggested')}>Use the suggestion</button>}
                  {o.example && <button type="button" className="secondary" disabled={busy !== undefined} title={o.example} onClick={() => void answer(o, 'example')}>Invent an example, to see</button>}
                </div>
                {o.suggestion && <p className="fine"><strong>Suggestion</strong> (only what your resume already states): {o.suggestion}</p>}
                {o.example && <p className="fine"><strong>An invented example</strong> (not true of you; for trying out a verdict only): {o.example}</p>}
              </>
            )}
          </li>
        ))}
      </ol>
      {fixable.length > 0 && (
        <p className="fine">
          {answered} of {fixable.length} answered{invented > 0 && <>, {invented} with an invented example</>}. After changing answers, build the roadmap again: the readers then read every variant as the resume would be with them.
        </p>
      )}
    </section>
  );
}
