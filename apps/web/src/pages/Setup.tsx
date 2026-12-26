import { useEffect, useState } from 'react';
import type { FormEvent } from 'react';
import type { ApiKeyStatus, PrivacyNotice, Status } from '@ffr/contract';
import { api } from '../api.ts';
import { message, when } from '../util.ts';

export function SetupPage({ onKeyChange }: { onKeyChange: (configured: boolean) => void }) {
  const [status, setStatus] = useState<Status>();
  const [notice, setNotice] = useState<PrivacyNotice>();
  const [key, setKey] = useState<ApiKeyStatus>();
  const [loadError, setLoadError] = useState<string>();

  useEffect(() => {
    Promise.all([api.getStatus({}), api.getPrivacyNotice({}), api.getApiKeyStatus({})])
      .then(([s, n, k]) => {
        setStatus(s);
        setNotice(n);
        setKey(k);
        onKeyChange(k.configured);
      })
      .catch((err) => setLoadError(message(err)));
  }, []);

  const changeKey = (k: ApiKeyStatus) => {
    setKey(k);
    onKeyChange(k.configured);
  };

  return (
    <>
        <h1>Setup</h1>
        {loadError && <p className="error" role="alert">{loadError}</p>}
        {notice && key && status && (
          <>
            <NoticeCard notice={notice} onChange={setNotice} />
            <KeyCard status={key} unlocked={notice.acknowledgedAt !== null} onChange={changeKey} />
            <HelperCard />
            <StatusCard status={status} />
          </>
        )}
    </>
  );
}

function NoticeCard({ notice, onChange }: { notice: PrivacyNotice; onChange: (n: PrivacyNotice) => void }) {
  const [error, setError] = useState<string>();
  const acknowledge = () =>
    api
      .acknowledgePrivacyNotice({ version: notice.version })
      .then(onChange)
      .catch((err) => setError(message(err)));

  return (
    <section className="card">
      <div className="step">Step 1</div>
      <h2>What leaves this computer</h2>
      <p>
        Everything you enter is stored on this computer. To analyse your resume and job listings, the app
        sends the following to {notice.provider}, using your own API key.
      </p>
      <h3>Sent to the model provider</h3>
      <dl>
        {notice.sentToProvider.map((item) => (
          <div key={item.what}>
            <dt>{item.what}</dt>
            <dd>{item.detail}</dd>
          </div>
        ))}
      </dl>
      <h3>Other outgoing requests</h3>
      <dl>
        {notice.otherOutbound.map((item) => (
          <div key={item.what}>
            <dt>{item.what}</dt>
            <dd>{item.detail}</dd>
          </div>
        ))}
      </dl>
      <h3>Never leaves this computer</h3>
      <ul>
        {notice.staysLocal.map((item) => (
          <li key={item}>{item}</li>
        ))}
      </ul>
      <p className="callout">{notice.currentBuild}</p>
      {notice.acknowledgedAt ? (
        <p className="ok">You confirmed you read this on {when(notice.acknowledgedAt)}.</p>
      ) : (
        <button type="button" onClick={acknowledge}>
          I have read this
        </button>
      )}
      {error && <p className="error" role="alert">{error}</p>}
    </section>
  );
}

function KeyCard(props: { status: ApiKeyStatus; unlocked: boolean; onChange: (s: ApiKeyStatus) => void }) {
  const { status, unlocked, onChange } = props;
  const [value, setValue] = useState('');
  const [error, setError] = useState<string>();
  const [replacing, setReplacing] = useState(false);

  const save = (event: FormEvent) => {
    event.preventDefault();
    setError(undefined);
    api
      .setApiKey({ apiKey: value })
      .then((s) => {
        onChange(s);
        setValue('');
        setReplacing(false);
      })
      .catch((err) => setError(message(err)));
  };
  const remove = () =>
    api
      .removeApiKey({})
      .then(onChange)
      .catch((err) => setError(message(err)));

  const fromEnvironment = status.source === 'environment';
  const showForm = !fromEnvironment && (!status.configured || replacing);

  return (
    <section className={unlocked ? 'card' : 'card locked'}>
      <div className="step">Step 2</div>
      <h2>Your API key</h2>
      {!unlocked && <p>Read and confirm the notice above before adding a key.</p>}
      {unlocked && fromEnvironment && (
        <p className="ok">
          Using the key from the <code>ANTHROPIC_API_KEY</code> environment variable: <code>{status.hint}</code>. It
          takes priority over any key saved here.
        </p>
      )}
      {unlocked && status.source === 'saved' && !replacing && (
        <>
          <p className="ok">
            A key is saved: <code>{status.hint}</code>
            {status.savedAt && <> (saved {when(status.savedAt)})</>}
          </p>
          <div className="row">
            <button type="button" className="secondary" onClick={() => setReplacing(true)}>
              Replace key
            </button>
            <button type="button" className="secondary danger" onClick={remove}>
              Remove key
            </button>
          </div>
        </>
      )}
      {unlocked && showForm && (
        <form onSubmit={save}>
          <label htmlFor="api-key">Anthropic API key</label>
          <div className="row">
            <input
              id="api-key"
              type="password"
              autoComplete="off"
              spellCheck={false}
              placeholder="sk-ant-..."
              value={value}
              onChange={(e) => setValue(e.target.value)}
            />
            <button type="submit" disabled={value.trim() === ''}>
              Save key
            </button>
            {replacing && (
              <button type="button" className="secondary" onClick={() => setReplacing(false)}>
                Cancel
              </button>
            )}
          </div>
        </form>
      )}
      {error && <p className="error" role="alert">{error}</p>}
      <p className="fine">
        The key is kept only in <code>{status.storedIn}</code> on this computer. It is never shown again in
        full and never stored in the database. Only the format is checked when you save; the
        provider checks the key itself the first time it is used.
      </p>
    </section>
  );
}

/** RR-44: pairing the browser helper that fills application forms for review. */
function HelperCard() {
  const [code, setCode] = useState<string>();
  const [answers, setAnswers] = useState<{ key: string; label: string; answer: string }[]>([]);
  useEffect(() => { api.listFormAnswers({}).then((r) => setAnswers(r.answers)).catch(() => undefined); }, []);
  const forget = (label: string) => api.saveFormAnswers({ answers: [{ label, answer: '' }] }).then((r) => setAnswers(r.answers)).catch((err) => setError(message(err)));
  const [note, setNote] = useState<string>();
  const [error, setError] = useState<string>();
  const get = (renew: boolean) => {
    setError(undefined);
    api.getHelperPairing({ renew })
      .then((r) => { setCode(r.code); setNote(renew ? 'New code made. The old one no longer works: paste this one into the helper.' : undefined); })
      .catch((err) => setError(message(err)));
  };
  const copy = () => {
    if (!code) return;
    navigator.clipboard.writeText(code).then(() => setNote('Copied. Paste it into the helper under “Pairing”.'), () => setNote('Could not copy: select the code and copy it yourself.'));
  };
  return (
    <section className="card">
      <h2>Browser helper</h2>
      <p>
        A small browser extension that fills the application form in front of you from your profile and saved answers, and attaches the resume chosen for that listing, for you to review.
        What it cannot fill it asks you once and remembers. It acts only when you press its button, never presses a button on the page, and never submits: you read every field and submit yourself. It can also save the listing you are viewing.
      </p>
      <ol>
        <li>In Chrome or Edge open <code>chrome://extensions</code>, switch on Developer mode, choose “Load unpacked” and pick the folder <code>apps/extension</code> of this app.</li>
        <li>Show the pairing code below and copy it.</li>
        <li>Click the helper’s icon, open “Pairing”, paste the code and save.</li>
      </ol>
      <p className="fine">The code lets the helper, and nothing else, ask this app for the values to place. Treat it like a password; make a new one if it may have been seen.</p>
      {code ? (
        <p><code style={{ wordBreak: 'break-all' }}>{code}</code></p>
      ) : null}
      <div>
        {!code && <button type="button" className="secondary" onClick={() => get(false)}>Show pairing code</button>}
        {code && <button type="button" onClick={copy}>Copy code</button>}{' '}
        {code && <button type="button" className="secondary" onClick={() => setCode(undefined)}>Hide</button>}{' '}
        {code && <button type="button" className="link" onClick={() => { if (window.confirm('Make a new code? The helper will stop working until you paste the new one into it.')) get(true); }}>Make a new code</button>}
      </div>
      {note && <p className="fine" role="status">{note}</p>}
      {answers.length > 0 && (
        <details>
          <summary>Answers you gave the helper ({answers.length})</summary>
          <p className="fine">Kept on this computer for the person in use, and placed when a form asks the same question. Never sent to the model.</p>
          <table>
            <tbody>
              {answers.map((a) => (
                <tr key={a.key}>
                  <th scope="row">{a.label}</th>
                  <td>{a.answer}</td>
                  <td><button type="button" className="link danger" onClick={() => void forget(a.label)}>Forget</button></td>
                </tr>
              ))}
            </tbody>
          </table>
        </details>
      )}
      {error && <p className="error" role="alert">{error}</p>}
    </section>
  );
}

function StatusCard({ status }: { status: Status }) {
  return (
    <section className="card">
      <h2>This installation</h2>
      <table>
        <tbody>
          <tr>
            <th scope="row">Version</th>
            <td>{status.appVersion}</td>
          </tr>
          <tr>
            <th scope="row">Data folder</th>
            <td>
              <code>{status.dataDirectory}</code>
            </td>
          </tr>
          <tr>
            <th scope="row">Data created</th>
            <td>{when(status.dataCreatedAt)}</td>
          </tr>
          <tr>
            <th scope="row">Times started</th>
            <td>{status.launchCount}</td>
          </tr>
          <tr>
            <th scope="row">Analysis model</th>
            <td>
              <code>{status.model}</code>
            </td>
          </tr>
        </tbody>
      </table>
      <p className="fine">No account, nothing hosted. Deleting the data folder resets the app.</p>
    </section>
  );
}
