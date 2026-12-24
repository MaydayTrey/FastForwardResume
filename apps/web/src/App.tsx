import { useEffect, useState } from 'react';
import type { FormEvent } from 'react';
import { ApiError } from '@ffr/contract';
import type { ApiKeyStatus, PrivacyNotice, Status } from '@ffr/contract';
import { api } from './api.ts';

const when = (iso: string) =>
  new Date(iso).toLocaleString(undefined, { dateStyle: 'medium', timeStyle: 'short' });

const message = (err: unknown) =>
  err instanceof ApiError ? err.message : 'The app could not be reached. Is it still running?';

export function App() {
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
      })
      .catch((err) => setLoadError(message(err)));
  }, []);

  return (
    <>
      <header className="top">
        <div className="brand">FastForwardResume</div>
        <div className="where">Running on this computer only</div>
      </header>
      <main>
        <h1>Setup</h1>
        {loadError && <p className="error" role="alert">{loadError}</p>}
        {notice && key && status && (
          <>
            <NoticeCard notice={notice} onChange={setNotice} />
            <KeyCard status={key} unlocked={notice.acknowledgedAt !== null} onChange={setKey} />
            <StatusCard status={status} />
          </>
        )}
      </main>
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
        </tbody>
      </table>
      <p className="fine">No account, nothing hosted. Deleting the data folder resets the app.</p>
    </section>
  );
}
