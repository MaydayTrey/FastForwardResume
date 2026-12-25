import { useEffect, useState } from 'react';
import type { Focus } from '@ffr/contract';
import { api } from '../api.ts';
import { message } from '../util.ts';

/**
 * Points the Gaps and Roadmap pages at every listing read, or at the one
 * listing the user really wants. Changing it costs nothing; the next run does.
 */
export function FocusPicker({ disabled, onChange }: { disabled?: boolean; onChange: () => void }) {
  const [focus, setFocus] = useState<Focus>();
  const [error, setError] = useState<string>();
  const [role, setRole] = useState('');
  useEffect(() => {
    api.getTarget({}).then((t) => setRole(t.target?.title ?? '')).catch(() => undefined);
    api.getFocus({}).then(setFocus).catch((err) => setError(message(err)));
  }, []);
  if (!focus || focus.options.length === 0) return error ? <p className="error" role="alert">{error}</p> : null;
  const save = async (listingId: string | null) => {
    setError(undefined);
    try {
      setFocus(await api.saveFocus({ listingId }));
      onChange();
    } catch (err) {
      setError(message(err));
    }
  };
  const chosen = focus.options.find((o) => o.id === focus.listingId);
  return (
    <div className="focus noprint">
      <label className="field">
        <span>Compare against</span>
        <select value={focus.listingId ?? ''} disabled={disabled} onChange={(e) => void save(e.target.value || null)}>
          <option value="">All {focus.options.length} listings read (what the role usually asks for)</option>
          {focus.options.map((o) => (
            <option key={o.id} value={o.id}>{o.company}: {o.title}{o.location ? ` (${o.location})` : ''}</option>
          ))}
        </select>
      </label>
      <p className="fine">
        {role !== '' && <>Based on the listings collected for your target role, <strong>{role}</strong>. </>}
        {chosen
          ? <>Everything on the Gaps and Roadmap pages is about <strong>{chosen.title}</strong> at <strong>{chosen.company}</strong> alone: its requirements, its readers, the additions that would answer it.</>
          : 'Pick one listing you really want to have the gaps, the readers and the roadmap worked out for that job alone.'}{' '}
        Changing this is free; running the analysis again for a new choice is charged as usual, and going back to a choice you already ran is not.
      </p>
      {error && <p className="error" role="alert">{error}</p>}
    </div>
  );
}
