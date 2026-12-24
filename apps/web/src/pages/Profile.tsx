import { useEffect, useState } from 'react';
import type { Profile, ProfileRecord, Resume } from '@ffr/contract';
import type { Go } from '../App.tsx';
import { api } from '../api.ts';
import { message, when } from '../util.ts';

type ListKey = 'education' | 'experience' | 'projects' | 'skills' | 'certifications';

const BLANK: { [K in ListKey]: Profile[K][number] } = {
  education: { institution: '', credential: '', field: '', startDate: '', endDate: '', details: [] },
  experience: { organization: '', title: '', location: '', startDate: '', endDate: '', highlights: [] },
  projects: { name: '', description: '', technologies: [], highlights: [] },
  skills: { name: '', category: '' },
  certifications: { name: '', issuer: '', date: '' },
};

const lines = (value: string) => value.split('\n');
const commas = (value: string) => value.split(',').map((v) => v.trimStart());
/** Drops the empty lines and entries left behind while typing. */
const tidy = (items: string[]) => items.map((v) => v.trim()).filter((v) => v !== '');

function clean(profile: Profile): Profile {
  return {
    ...profile,
    contact: { ...profile.contact, links: tidy(profile.contact.links) },
    education: profile.education.map((e) => ({ ...e, details: tidy(e.details) })),
    experience: profile.experience.map((e) => ({ ...e, highlights: tidy(e.highlights) })),
    projects: profile.projects.map((p) => ({ ...p, technologies: tidy(p.technologies), highlights: tidy(p.highlights) })),
    skills: profile.skills.filter((s) => s.name.trim() !== ''),
    certifications: profile.certifications.filter((c) => c.name.trim() !== ''),
  };
}

function Field(props: { label: string; value: string; onChange: (v: string) => void; wide?: boolean; rows?: number }) {
  const { label, value, onChange, wide, rows } = props;
  return (
    <label className={wide ? 'field wide' : 'field'}>
      <span>{label}</span>
      {rows ? (
        <textarea rows={rows} value={value} onChange={(e) => onChange(e.target.value)} />
      ) : (
        <input type="text" value={value} onChange={(e) => onChange(e.target.value)} />
      )}
    </label>
  );
}

export function ProfilePage({ keyConfigured, go }: { keyConfigured: boolean | undefined; go: Go }) {
  const [resume, setResume] = useState<Resume | null>();
  const [record, setRecord] = useState<ProfileRecord | null>();
  const [draft, setDraft] = useState<Profile>();
  const [dirty, setDirty] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string>();

  const show = (r: ProfileRecord | null) => {
    setRecord(r);
    setDraft(r?.data);
    setDirty(false);
  };

  useEffect(() => {
    Promise.all([api.getResume({}), api.getProfile({})])
      .then(([r, p]) => {
        setResume(r.resume);
        show(p.profile);
      })
      .catch((err) => setError(message(err)));
  }, []);

  const run = async (action: () => Promise<ProfileRecord>) => {
    setError(undefined);
    setBusy(true);
    try {
      show(await action());
    } catch (err) {
      setError(message(err));
    } finally {
      setBusy(false);
    }
  };

  const edit = (change: (p: Profile) => Profile) => {
    setDraft((p) => (p ? change(p) : p));
    setDirty(true);
  };
  const setContact = (key: keyof Profile['contact'], value: string | string[]) =>
    edit((p) => ({ ...p, contact: { ...p.contact, [key]: value } }));

  function listEditor<K extends ListKey>(key: K) {
    type Item = Profile[K][number];
    const items = (draft?.[key] ?? []) as Item[];
    return {
      items,
      set: (index: number, patch: Partial<Item>) =>
        edit((p) => ({ ...p, [key]: (p[key] as Item[]).map((item, i) => (i === index ? { ...item, ...patch } : item)) })),
      add: () => edit((p) => ({ ...p, [key]: [...(p[key] as Item[]), BLANK[key]] })),
      remove: (index: number) => edit((p) => ({ ...p, [key]: (p[key] as Item[]).filter((_, i) => i !== index) })),
    };
  }

  if (resume === undefined) return <><h1>Profile</h1>{error && <p className="error" role="alert">{error}</p>}</>;

  if (resume === null || !resume.textConfirmedAt) {
    return (
      <>
        <h1>Profile</h1>
        <section className="card">
          <p>{resume === null ? 'Upload your resume first.' : 'Confirm the text extracted from your resume first.'}</p>
          <button type="button" onClick={() => go('resume')}>
            Go to Resume
          </button>
        </section>
      </>
    );
  }

  if (!record || !draft) {
    return (
      <>
        <h1>Profile</h1>
        <section className="card">
          <h2>Build your profile</h2>
          <p>
            Your confirmed resume text is read once into separate sections: education, experience, projects and skills.
            You can correct anything afterwards. This sends the resume text to the model provider and usually takes
            under a minute.
          </p>
          {keyConfigured === false ? (
            <>
              <p className="error">Add your API key in Setup first.</p>
              <button type="button" onClick={() => go('setup')}>
                Go to Setup
              </button>
            </>
          ) : (
            <button type="button" disabled={busy} onClick={() => void run(() => api.extractProfile({ resumeId: resume.id }))}>
              {busy ? 'Reading your resume…' : 'Build profile from resume'}
            </button>
          )}
          {error && <p className="error" role="alert">{error}</p>}
        </section>
      </>
    );
  }

  const education = listEditor('education');
  const experience = listEditor('experience');
  const projects = listEditor('projects');
  const skills = listEditor('skills');
  const certifications = listEditor('certifications');

  return (
    <>
      <h1>Profile</h1>
      <p className="fine">
        From <strong>{resume.fileName}</strong>. {record.origin === 'edited' ? 'Edited' : 'Read from your resume'}{' '}
        {when(record.updatedAt)}. Check each section and correct anything that is wrong or in the wrong place.
      </p>

      <section className="card">
        <h2>Contact</h2>
        <div className="grid">
          <Field label="Name" value={draft.contact.name} onChange={(v) => setContact('name', v)} />
          <Field label="Email" value={draft.contact.email} onChange={(v) => setContact('email', v)} />
          <Field label="Phone" value={draft.contact.phone} onChange={(v) => setContact('phone', v)} />
          <Field label="Location" value={draft.contact.location} onChange={(v) => setContact('location', v)} />
          <Field label="Links (one per line)" wide rows={2} value={draft.contact.links.join('\n')} onChange={(v) => setContact('links', lines(v))} />
          <Field label="Summary" wide rows={3} value={draft.summary} onChange={(v) => edit((p) => ({ ...p, summary: v }))} />
        </div>
      </section>

      <section className="card">
        <h2>Education <span className="count">{education.items.length}</span></h2>
        {education.items.map((item, i) => (
          <fieldset key={i} className="entry">
            <legend>Education {i + 1}</legend>
            <div className="grid">
              <Field label="School" value={item.institution} onChange={(v) => education.set(i, { institution: v })} />
              <Field label="Degree or course" value={item.credential} onChange={(v) => education.set(i, { credential: v })} />
              <Field label="Field of study" value={item.field} onChange={(v) => education.set(i, { field: v })} />
              <div className="pair">
                <Field label="Start" value={item.startDate} onChange={(v) => education.set(i, { startDate: v })} />
                <Field label="End" value={item.endDate} onChange={(v) => education.set(i, { endDate: v })} />
              </div>
              <Field label="Details (one per line)" wide rows={2} value={item.details.join('\n')} onChange={(v) => education.set(i, { details: lines(v) })} />
            </div>
            <button type="button" className="link danger" onClick={() => education.remove(i)}>Remove</button>
          </fieldset>
        ))}
        <button type="button" className="secondary" onClick={education.add}>Add education</button>
      </section>

      <section className="card">
        <h2>Work experience <span className="count">{experience.items.length}</span></h2>
        {experience.items.length === 0 && <p className="fine">None found. That is common for a first job search.</p>}
        {experience.items.map((item, i) => (
          <fieldset key={i} className="entry">
            <legend>Experience {i + 1}</legend>
            <div className="grid">
              <Field label="Job title" value={item.title} onChange={(v) => experience.set(i, { title: v })} />
              <Field label="Organisation" value={item.organization} onChange={(v) => experience.set(i, { organization: v })} />
              <Field label="Location" value={item.location} onChange={(v) => experience.set(i, { location: v })} />
              <div className="pair">
                <Field label="Start" value={item.startDate} onChange={(v) => experience.set(i, { startDate: v })} />
                <Field label="End" value={item.endDate} onChange={(v) => experience.set(i, { endDate: v })} />
              </div>
              <Field label="Highlights (one per line)" wide rows={4} value={item.highlights.join('\n')} onChange={(v) => experience.set(i, { highlights: lines(v) })} />
            </div>
            <button type="button" className="link danger" onClick={() => experience.remove(i)}>Remove</button>
          </fieldset>
        ))}
        <button type="button" className="secondary" onClick={experience.add}>Add experience</button>
      </section>

      <section className="card">
        <h2>Projects <span className="count">{projects.items.length}</span></h2>
        {projects.items.map((item, i) => (
          <fieldset key={i} className="entry">
            <legend>Project {i + 1}</legend>
            <div className="grid">
              <Field label="Name" value={item.name} onChange={(v) => projects.set(i, { name: v })} />
              <Field label="Technologies (comma separated)" value={item.technologies.join(', ')} onChange={(v) => projects.set(i, { technologies: commas(v) })} />
              <Field label="Description" wide rows={2} value={item.description} onChange={(v) => projects.set(i, { description: v })} />
              <Field label="Highlights (one per line)" wide rows={3} value={item.highlights.join('\n')} onChange={(v) => projects.set(i, { highlights: lines(v) })} />
            </div>
            <button type="button" className="link danger" onClick={() => projects.remove(i)}>Remove</button>
          </fieldset>
        ))}
        <button type="button" className="secondary" onClick={projects.add}>Add project</button>
      </section>

      <section className="card">
        <h2>Skills <span className="count">{skills.items.length}</span></h2>
        {skills.items.map((item, i) => (
          <div key={i} className="line">
            <Field label="Skill" value={item.name} onChange={(v) => skills.set(i, { name: v })} />
            <Field label="Category" value={item.category} onChange={(v) => skills.set(i, { category: v })} />
            <button type="button" className="link danger" aria-label={`Remove skill ${item.name || i + 1}`} onClick={() => skills.remove(i)}>Remove</button>
          </div>
        ))}
        <button type="button" className="secondary" onClick={skills.add}>Add skill</button>
      </section>

      <section className="card">
        <h2>Certifications <span className="count">{certifications.items.length}</span></h2>
        {certifications.items.map((item, i) => (
          <div key={i} className="line">
            <Field label="Certification" value={item.name} onChange={(v) => certifications.set(i, { name: v })} />
            <Field label="Issuer" value={item.issuer} onChange={(v) => certifications.set(i, { issuer: v })} />
            <Field label="Date" value={item.date} onChange={(v) => certifications.set(i, { date: v })} />
            <button type="button" className="link danger" aria-label={`Remove certification ${item.name || i + 1}`} onClick={() => certifications.remove(i)}>Remove</button>
          </div>
        ))}
        <button type="button" className="secondary" onClick={certifications.add}>Add certification</button>
      </section>

      <div className="savebar">
        {error && <p className="error" role="alert">{error}</p>}
        <p className="fine">{dirty ? 'You have unsaved changes.' : 'All changes saved.'}</p>
        <button type="button" className="secondary" disabled={!dirty || busy} onClick={() => show(record)}>
          Discard changes
        </button>
        <button type="button" disabled={!dirty || busy} onClick={() => void run(() => api.saveProfile({ resumeId: resume.id, data: clean(draft) }))}>
          Save profile
        </button>
        <button type="button" className="secondary" disabled={dirty} onClick={() => go('target')}>
          Continue to target role
        </button>
      </div>
    </>
  );
}
