import { useEffect, useState } from 'react';
import type { FormEvent } from 'react';
import type { ApplicantDetails, ApplicationKit, Arrangement, KitQuestionId, TailoredResume } from '@ffr/contract';
import { api } from '../api.ts';
import { day, message, today, when } from '../util.ts';
import { ARRANGEMENT_LABELS, entries } from './trackerLabels.ts';

/** A value with a button that puts it on the clipboard, ready to paste into a form. */
function Copy({ label, value }: { label: string; value: string }) {
  const [state, setState] = useState<'idle' | 'copied' | 'failed'>('idle');
  if (value.trim() === '') return null;
  const copy = () =>
    navigator.clipboard
      .writeText(value)
      .then(() => setState('copied'), () => setState('failed'))
      .finally(() => window.setTimeout(() => setState('idle'), 1500));
  return (
    <div className="copyrow">
      <dt>{label}</dt>
      <dd>{value}</dd>
      <button type="button" className="secondary small" aria-label={`Copy ${label}`} onClick={() => void copy()}>
        {state === 'copied' ? 'Copied' : state === 'failed' ? 'Select and copy' : 'Copy'}
      </button>
    </div>
  );
}

const YES_NO = [['', 'Not answered'], ['yes', 'Yes'], ['no', 'No']] as const;
const dates = (start: string, end: string) => [start, end].filter(Boolean).join(' - ');

/** RR-41 and RR-42: everything one application form asks for, ready to copy, and one button to log it. */
/** RR-45: a truthful reorder of the resume for this listing, reviewed and then saved as a version. */
function Tailor({ listingId, company, keyConfigured, disabled, onSaved }: { listingId: string; company: string; keyConfigured: boolean | undefined; disabled: boolean; onSaved: (versionId: string) => Promise<void> }) {
  const [draft, setDraft] = useState<TailoredResume>();
  const [text, setText] = useState('');
  const [name, setName] = useState(`For ${company || 'this listing'}`.slice(0, 80));
  const [busy, setBusy] = useState('');
  const [error, setError] = useState<string>();
  const [saved, setSaved] = useState<string>();
  const act = async (what: string, action: () => Promise<void>) => {
    setBusy(what);
    setError(undefined);
    try {
      await action();
    } catch (err) {
      setError(message(err));
    } finally {
      setBusy('');
    }
  };
  const still = draft ? draft.unverified.filter((u) => text.includes(u)) : [];
  return (
    <div className="tailor">
      <h3>Tailor it to this listing</h3>
      {!draft && (
        <>
          <p className="fine">Reorders and re-emphasises your resume for this listing: the most relevant parts first, the rest trimmed. It may not add anything you have not done. One request; the listing and your resume without email and phone are sent. Nothing is saved until you save it.</p>
          {keyConfigured === false && <p className="fine">Add your API key in <a href="#setup">Setup</a> first.</p>}
          <button type="button" className="secondary" disabled={disabled || busy !== '' || keyConfigured === false} onClick={() => void act('draft', async () => { const d = await api.tailorResume({ listingId }); setDraft(d); setText(d.text); setSaved(undefined); })}>
            {busy === 'draft' ? 'Tailoring… this can take a minute' : 'Tailor my resume to this listing'}
          </button>
        </>
      )}
      {draft && (
        <>
          {draft.changes.length > 0 && (
            <>
              <p className="fine"><strong>What changed</strong></p>
              <ul>{draft.changes.map((c, i) => <li key={i}>{c}</li>)}</ul>
            </>
          )}
          {still.length > 0 ? (
            <p className="callout warn"><strong>Check these before saving.</strong> They are in the draft but not in your resume, so they may be invented: {still.map((u) => `“${u}”`).join(', ')}. Remove or correct anything that is not true. (Found by a simple comparison; some may be harmless rewording.)</p>
          ) : (
            <p className="fine">Every number and name in the draft is also in your resume.</p>
          )}
          <label className="field wide">
            <span>The tailored resume. Read it through and edit it; it goes out under your name.</span>
            <textarea rows={22} value={text} onChange={(e) => setText(e.target.value)} />
          </label>
          <div className="row spaced">
            <label className="field">
              <span>Save as version</span>
              <input type="text" value={name} maxLength={80} onChange={(e) => setName(e.target.value)} />
            </label>
            <span>
              <button type="button" className="secondary" disabled={busy !== ''} onClick={() => setDraft(undefined)}>Discard</button>{' '}
              <button type="button" disabled={busy !== '' || name.trim() === '' || text.trim().length < 20} onClick={() => void act('save', async () => { const v = await api.saveTailoredVersion({ listingId, name, text }); await onSaved(v.id); setSaved(v.name); setDraft(undefined); })}>Save and attach this version</button>
            </span>
          </div>
        </>
      )}
      {saved && <p className="ok" role="status">Saved as “{saved}” and chosen for this application. Paste its text into your resume file before attaching: the app does not produce the file itself.</p>}
      {error && <p className="error" role="alert">{error}</p>}
    </div>
  );
}

export function ApplyPage({ listingId, keyConfigured }: { listingId: string; keyConfigured: boolean | undefined }) {
  const [kit, setKit] = useState<ApplicationKit>();
  const [details, setDetails] = useState<ApplicantDetails>();
  const [answers, setAnswers] = useState<Record<string, string>>({});
  const [appliedOn, setAppliedOn] = useState(today());
  const [arrangement, setArrangement] = useState<Arrangement | ''>('');
  const [busy, setBusy] = useState('');
  const [error, setError] = useState<string>();
  const [notice, setNotice] = useState<string>();

  const show = (k: ApplicationKit) => {
    setKit(k);
    setDetails(k.details);
    setAnswers(Object.fromEntries(k.answers.map((a) => [a.id, a.answer])));
  };
  useEffect(() => {
    setKit(undefined);
    api
      .getKit({ listingId })
      .then(show)
      .catch((err) => setError(message(err)));
  }, [listingId]);

  const run = async (what: string, action: () => Promise<void>) => {
    setError(undefined);
    setNotice(undefined);
    setBusy(what);
    try {
      await action();
    } catch (err) {
      setError(message(err));
    } finally {
      setBusy('');
    }
  };

  if (!kit || !details) {
    return (
      <>
        <h1>Application kit</h1>
        {error ? <p className="error" role="alert">{error}</p> : <p className="fine">Loading…</p>}
        <p><a href="#listings">Back to listings</a></p>
      </>
    );
  }

  const { listing, profile } = kit;
  const applied = kit.applicationId !== null;
  const version = kit.versions.find((v) => v.id === kit.resumeVersionId);
  const edited = kit.answers.some((a) => (answers[a.id] ?? '') !== a.answer);
  const saveDetails = (event: FormEvent) => {
    event.preventDefault();
    void run('details', async () => {
      setDetails(await api.saveApplicantDetails(details));
      setNotice('Saved. These answers are used for every application.');
    });
  };
  const set = <K extends keyof ApplicantDetails>(key: K, value: ApplicantDetails[K]) => setDetails({ ...details, [key]: value });

  return (
    <>
      <p className="fine"><a href="#listings">← Back to listings</a></p>
      <h1>
        Apply: {listing.title} <span className="fine">at {listing.company}</span>
        {applied && <span className="status status-applied">Applied {kit.appliedOn && day(kit.appliedOn)}</span>}
      </h1>
      <p className="fine">
        {[listing.location, listing.arrangement && ARRANGEMENT_LABELS[listing.arrangement], listing.postedOn && `posted ${day(listing.postedOn)}`].filter(Boolean).join(' · ')}
      </p>
      <p>
        Open the employer’s form, copy each answer across, attach the resume named below, and submit it yourself. Then
        come back and press “I applied”. Nothing is filled in or sent for you.
      </p>
      {notice && <p className="ok" role="status">{notice}</p>}
      {error && <p className="error" role="alert">{error}</p>}

      <section className="card">
        <h2><span className="stepno">1</span> Open the form</h2>
        {kit.applyLink ? (
          <p>
            <a className="button" href={kit.applyLink} target="_blank" rel="noreferrer noopener">Open the employer’s posting</a>{' '}
            <span className="fine">Opens in a new tab. If you use a form-filling extension, it works there as usual.</span>
          </p>
        ) : (
          <p className="fine">This listing has no link. Find the posting on the employer’s careers page.</p>
        )}
      </section>

      <section className="card">
        <h2><span className="stepno">2</span> Resume to attach</h2>
        {kit.versions.length === 0 ? (
          <p>You have no resume version yet. <a href="#resume">Create one on the Resume page</a>, then come back.</p>
        ) : (
          <>
            <label className="field">
              <span>Resume version</span>
              <select
                value={kit.resumeVersionId ?? ''}
                disabled={applied || busy !== ''}
                onChange={(e) => void run('resume', async () => show(await api.chooseKitResume({ listingId, resumeVersionId: e.target.value })))}
              >
                {kit.versions.map((v) => <option key={v.id} value={v.id}>{v.name}{v.milestone && ` (${v.milestone})`}</option>)}
              </select>
            </label>
            {version && <p className="fine">Attach the file <strong>{version.fileName}</strong>. {applied ? 'A copy of this version was kept with the application.' : 'A copy of this version is kept when you log the application.'}</p>}
          </>
        )}
        {!applied && <Tailor listingId={listingId} company={kit.listing.company} keyConfigured={keyConfigured} disabled={busy !== ''} onSaved={async (versionId) => show(await api.chooseKitResume({ listingId, resumeVersionId: versionId }))} />}
      </section>

      <section className="card">
        <h2><span className="stepno">3</span> Details to copy</h2>
        {!profile ? (
          <p>No profile yet. <a href="#profile">Build your profile from your resume</a> and your details will appear here.</p>
        ) : (
          <>
            <h3>Contact</h3>
            <dl className="copy">
              <Copy label="Name" value={profile.contact.name} />
              <Copy label="Email" value={profile.contact.email} />
              <Copy label="Phone" value={profile.contact.phone} />
              <Copy label="Location" value={profile.contact.location} />
              {profile.contact.links.map((link, i) => <Copy key={i} label={/linkedin/i.test(link) ? 'LinkedIn' : /github/i.test(link) ? 'GitHub' : 'Link'} value={link} />)}
            </dl>
            {profile.education.length > 0 && <h3>Education</h3>}
            {profile.education.map((e, i) => (
              <dl className="copy" key={i}>
                <Copy label="School" value={e.institution} />
                <Copy label="Degree" value={e.credential} />
                <Copy label="Field" value={e.field} />
                <Copy label="Dates" value={dates(e.startDate, e.endDate)} />
              </dl>
            ))}
            {profile.experience.length > 0 && <h3>Work history</h3>}
            {profile.experience.map((x, i) => (
              <dl className="copy" key={i}>
                <Copy label="Employer" value={x.organization} />
                <Copy label="Job title" value={x.title} />
                <Copy label="Location" value={x.location} />
                <Copy label="Dates" value={dates(x.startDate, x.endDate)} />
                <Copy label="What you did" value={x.highlights.join('\n')} />
              </dl>
            ))}
            {profile.skills.length > 0 && (
              <>
                <h3>Skills</h3>
                <dl className="copy"><Copy label="Skills" value={profile.skills.map((s) => s.name).join(', ')} /></dl>
              </>
            )}
          </>
        )}

        <h3>Questions most forms ask</h3>
        <p className="fine">Answer these once; they are kept on this computer for every application and are never sent to the model.</p>
        <form onSubmit={saveDetails}>
          <div className="grid">
            {([['authorizedToWork', 'Authorised to work in the US?'], ['needsSponsorship', 'Need visa sponsorship now or later?'], ['willingToRelocate', 'Willing to relocate?']] as const).map(([key, label]) => (
              <label className="field" key={key}>
                <span>{label}</span>
                <select value={details[key]} onChange={(e) => set(key, e.target.value as ApplicantDetails[typeof key])}>
                  {YES_NO.map(([value, text]) => <option key={value} value={value}>{text}</option>)}
                </select>
              </label>
            ))}
            {([['availableFrom', 'Earliest start date', 80], ['graduation', 'Graduation date', 60], ['gpa', 'GPA', 20], ['desiredPay', 'Pay expected', 80]] as const).map(([key, label, max]) => (
              <label className="field" key={key}>
                <span>{label}</span>
                <input type="text" value={details[key]} maxLength={max} onChange={(e) => set(key, e.target.value)} />
              </label>
            ))}
          </div>
          <p><button type="submit" className="secondary" disabled={busy !== ''}>Save these answers</button></p>
        </form>
        <dl className="copy">
          <Copy label="Authorised to work" value={kit.details.authorizedToWork && (kit.details.authorizedToWork === 'yes' ? 'Yes' : 'No')} />
          <Copy label="Needs sponsorship" value={kit.details.needsSponsorship && (kit.details.needsSponsorship === 'yes' ? 'Yes' : 'No')} />
          <Copy label="Start date" value={kit.details.availableFrom} />
          <Copy label="Graduation" value={kit.details.graduation} />
          <Copy label="GPA" value={kit.details.gpa} />
          <Copy label="Pay expected" value={kit.details.desiredPay} />
        </dl>
      </section>

      <section className="card">
        <h2><span className="stepno">4</span> Answers to open questions</h2>
        <p className="fine">
          First drafts written from your profile and this listing. They use only what your profile says; read each one
          and put it in your own words before you send it. Drafting sends this listing and your profile, without your
          name or contact details, to the model.
        </p>
        {!kit.canDraft && <p className="callout">This listing has too little text to draft from. Open the posting and write your answers there.</p>}
        {kit.canDraft && (
          <p>
            <button
              type="button"
              className={kit.answers.length > 0 ? 'secondary' : undefined}
              disabled={busy !== '' || !profile || keyConfigured === false}
              onClick={() => {
                if (kit.answersEdited && !window.confirm('Draft again? Your edited answers will be replaced.')) return;
                void run('draft', async () => show(await api.draftKitAnswers({ listingId })));
              }}
            >
              {busy === 'draft' ? 'Drafting…' : kit.answers.length > 0 ? 'Draft again' : 'Draft answers'}
            </button>{' '}
            {keyConfigured === false && <span className="fine">Add your API key in <a href="#setup">Setup</a> first.</span>}
            {!profile && <span className="fine">Build your profile first.</span>}
            {kit.answersDraftedAt && <span className="fine">Drafted {when(kit.answersDraftedAt)}{kit.answersEdited && ', edited by you'}.</span>}
          </p>
        )}
        {kit.answers.map((a) => (
          <div className="answer" key={a.id}>
            <label htmlFor={`answer-${a.id}`}>{a.question}</label>
            <textarea id={`answer-${a.id}`} rows={5} maxLength={1500} value={answers[a.id] ?? ''} onChange={(e) => setAnswers({ ...answers, [a.id]: e.target.value })} />
            <dl className="copy bare"><Copy label={a.question} value={answers[a.id] ?? ''} /></dl>
          </div>
        ))}
        {kit.answers.length > 0 && (
          <p>
            <button
              type="button"
              className="secondary"
              disabled={busy !== '' || !edited}
              onClick={() => void run('answers', async () => {
                show(await api.saveKitAnswers({ listingId, answers: kit.answers.map((a) => ({ id: a.id as KitQuestionId, answer: answers[a.id] ?? '' })) }));
                setNotice('Your wording is saved.');
              })}
            >
              Save my wording
            </button>
          </p>
        )}
      </section>

      <section className="card">
        <h2><span className="stepno">5</span> Log it</h2>
        {applied ? (
          <p className="ok">
            Logged as applied on {kit.appliedOn && day(kit.appliedOn)} with “{version?.name}”. <a href="#applications">See it on the Applications page</a>, where you record what happens next.
          </p>
        ) : (
          <>
            <p className="fine">Once you have submitted the employer’s form, log it here. The company, position, link and a copy of the resume are filled in from this listing.</p>
            <div className="line">
              <label className="field">
                <span>Date applied</span>
                <input type="date" value={appliedOn} max={today()} onChange={(e) => setAppliedOn(e.target.value)} />
              </label>
              {listing.arrangement === null && (
                <label className="field">
                  <span>Work arrangement (the listing does not say)</span>
                  <select value={arrangement} onChange={(e) => setArrangement(e.target.value as Arrangement | '')}>
                    <option value="">Choose…</option>
                    {entries(ARRANGEMENT_LABELS).map(([value, label]) => <option key={value} value={value}>{label}</option>)}
                  </select>
                </label>
              )}
              <button
                type="button"
                disabled={busy !== '' || !kit.resumeVersionId || appliedOn === '' || (listing.arrangement === null && arrangement === '')}
                onClick={() => void run('applied', async () => {
                  const result = await api.confirmApplied({ listingId, resumeVersionId: kit.resumeVersionId!, appliedOn, arrangement: arrangement || null });
                  show(result.kit);
                  setNotice(`Logged your application to ${result.application.company.name}.`);
                })}
              >
                {busy === 'applied' ? 'Logging…' : 'I applied'}
              </button>
            </div>
            {!kit.resumeVersionId && <p className="fine">Choose a resume version in step 2 first.</p>}
          </>
        )}
      </section>
    </>
  );
}
