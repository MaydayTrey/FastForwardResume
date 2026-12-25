import { useEffect, useState } from 'react';
import type { FormEvent } from 'react';
import type { InvestmentPlan, InvestmentPlanRecord } from '@ffr/contract';
import { api } from '../api.ts';
import { message, when } from '../util.ts';

/** RR-19: how much the user will invest and which parts of the resume a roadmap may add to. */
export function PlanPage() {
  const [record, setRecord] = useState<InvestmentPlanRecord>();
  const [plan, setPlan] = useState<InvestmentPlan>();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string>();
  const [saved, setSaved] = useState(false);

  useEffect(() => {
    api
      .getInvestmentPlan({})
      .then((r) => {
        setRecord(r);
        setPlan(r.plan);
      })
      .catch((err) => setError(message(err)));
  }, []);

  if (!plan || !record) {
    return (
      <>
        <h1>Plan</h1>
        {error ? <p className="error" role="alert">{error}</p> : <p className="fine">Loading…</p>}
      </>
    );
  }

  const change = (next: Partial<InvestmentPlan>) => {
    setSaved(false);
    setPlan({ ...plan, ...next });
  };
  const education = (next: Partial<InvestmentPlan['education']>) => change({ education: { ...plan.education, ...next } });
  const weeks = Math.max(1, Math.round(plan.timeframe.unit === 'years' ? plan.timeframe.amount * 52 : (plan.timeframe.amount * 52) / 12));
  const degree = plan.education.bachelors || plan.education.masters;
  const save = (event: FormEvent) => {
    event.preventDefault();
    setError(undefined);
    setBusy(true);
    api
      .saveInvestmentPlan(plan)
      .then((r) => {
        setRecord(r);
        setPlan(r.plan);
        setSaved(true);
      })
      .catch((err) => setError(message(err)))
      .finally(() => setBusy(false));
  };

  return (
    <>
      <h1>Plan</h1>
      <p>Say how much time you can put in and which parts of your resume may change.</p>
      <p className="callout">
        <strong>Saving this does not produce resumes yet.</strong> These are the settings the roadmap will work within.
        The resume variants and the plan to reach them arrive with the roadmap, in a later build. Nothing here is sent
        anywhere.
      </p>
      <form onSubmit={save}>
        <section className="card">
          <h2>How much you will invest</h2>
          <div className="line">
            <label className="field">
              <span>Timeframe</span>
              <input type="number" min={1} max={plan.timeframe.unit === 'years' ? 10 : 120} required value={plan.timeframe.amount} onChange={(e) => change({ timeframe: { ...plan.timeframe, amount: Number(e.target.value) } })} />
            </label>
            <label className="field">
              <span>Unit</span>
              <select value={plan.timeframe.unit} onChange={(e) => change({ timeframe: { amount: Math.min(plan.timeframe.amount, e.target.value === 'years' ? 10 : 120), unit: e.target.value as 'months' | 'years' } })}>
                <option value="months">Months</option>
                <option value="years">Years</option>
              </select>
            </label>
            <label className="field">
              <span>Hours per week</span>
              <input type="number" min={1} max={80} required value={plan.hoursPerWeek} onChange={(e) => change({ hoursPerWeek: Number(e.target.value) })} />
            </label>
          </div>
          <p>That is about <strong>{weeks} weeks</strong> and <strong>{(weeks * plan.hoursPerWeek).toLocaleString()} hours</strong> in all.</p>
        </section>

        <section className="card">
          <h2>What may change on your resume</h2>
          <fieldset className="entry">
            <legend>Skills</legend>
            <label><input type="checkbox" checked={plan.skills} onChange={(e) => change({ skills: e.target.checked })} /> New skills may be added</label>
          </fieldset>
          <fieldset className="entry">
            <legend>Education</legend>
            <div className="checks">
              <label><input type="checkbox" checked={plan.education.certification} onChange={(e) => education({ certification: e.target.checked })} /> Certification</label>
              <label><input type="checkbox" checked={plan.education.bachelors} onChange={(e) => education({ bachelors: e.target.checked })} /> Bachelor’s degree</label>
              <label><input type="checkbox" checked={plan.education.masters} onChange={(e) => education({ masters: e.target.checked })} /> Master’s degree</label>
            </div>
            {degree && (
              <label className="field">
                <span>College, if you have one in mind</span>
                <input type="text" maxLength={160} value={plan.education.college} onChange={(e) => education({ college: e.target.value })} />
              </label>
            )}
          </fieldset>
          <fieldset className="entry">
            <legend>Projects</legend>
            <label><input type="checkbox" checked={plan.projects} onChange={(e) => change({ projects: e.target.checked })} /> New projects may be added</label>
          </fieldset>
          <fieldset className="entry">
            <legend>Work experience</legend>
            <label><input type="checkbox" checked={plan.workExperience} onChange={(e) => change({ workExperience: e.target.checked })} /> Jobs or internships may be proposed</label>
            <p className="fine">Off unless you turn it on. When on, roles and how long to hold them may be proposed as steps toward a more distant goal.</p>
          </fieldset>
        </section>

        <section className="card">
          <h2>How many paths to compare</h2>
          <label className="field">
            <span>Resume variants: {plan.variants}</span>
            <input type="range" min={3} max={10} step={1} value={plan.variants} aria-valuetext={`${plan.variants} variants`} onChange={(e) => change({ variants: Number(e.target.value) })} />
          </label>
          <p className="fine">Between three and ten. Each variant is a different set of additions; more variants cost more to score.</p>
        </section>

        <div className="row spaced">
          <p className={saved ? 'ok' : 'fine'} role="status">
            {saved ? 'Saved. The roadmap will use these settings when it is built; there is nothing more to see yet.' : record.savedAt ? `Last saved ${when(record.savedAt)}.` : 'These are the starting values; nothing is saved yet.'}
          </p>
          <button type="submit" disabled={busy}>Save plan</button>
        </div>
        {error && <p className="error" role="alert">{error}</p>}
      </form>
    </>
  );
}
