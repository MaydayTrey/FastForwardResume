import { describe, expect, it } from 'vitest';
import type { ApplicationKit, FormField, Listing } from '@ffr/records';
import { memorySettings } from '../testing.ts';
import { listingForPage, planFormFill } from './formFill.ts';
import { listFormAnswers, questionKey, saveFormAnswers } from './formAnswers.ts';
import { newPairingCode, pairingCode, pairingMatches } from './pairing.ts';

const profile = {
  contact: { name: 'Ada Marie Lovelace', email: 'ada@example.com', phone: '555-0134', location: 'Austin, TX', links: ['linkedin.com/in/ada', 'https://github.com/ada', 'https://ada.example.com'] },
  summary: '',
  education: [{ institution: 'University of Texas', credential: 'BSc', field: 'Mathematics', startDate: '2022', endDate: 'May 2026', details: [] }],
  experience: [{ organization: 'Globex', title: 'Data Analyst Intern', location: '', startDate: '', endDate: '', highlights: [] }],
} as unknown as NonNullable<ApplicationKit['profile']>;
const details = { authorizedToWork: 'yes', needsSponsorship: 'no', willingToRelocate: '', availableFrom: 'June 2026', graduation: '', gpa: '3.7', desiredPay: '' } as ApplicationKit['details'];
const kit = { profile, details, answers: [{ id: 'whyRole', question: '', answer: 'Because I like dashboards.' }, { id: 'about', question: '', answer: '' }] } as unknown as ApplicationKit;

let n = 0;
const field = (label: string, type: FormField['type'] = 'text', over: Partial<FormField> = {}): FormField => ({ id: `f${++n}`, label, name: '', type, options: [], required: false, ...over });
const plan = (fields: FormField[], k: ApplicationKit | null = kit, saved: Record<string, string> = {}) => {
  const { fills, left, attach } = planFormFill(k, fields, { profile, details }, new Map(Object.entries(saved).map(([q, a]) => [questionKey(q), a])));
  return { attach: fields.filter((f) => attach.includes(f.id)).map((f) => f.label), ask: Object.fromEntries(fields.map((f) => [f.label, left.find((x) => x.id === f.id)?.ask])), values: Object.fromEntries(fields.map((f) => [f.label, fills.find((x) => x.id === f.id)?.value])), why: Object.fromEntries(fields.map((f) => [f.label, left.find((x) => x.id === f.id)?.why])) };
};

describe('which details go in which field (RR-44)', () => {
  it('fills what is plainly asked for from the profile and the saved answers', () => {
    const { values } = plan([
      field('First Name'), field('Last Name'), field('Email', 'email'), field('Phone', 'tel'), field('LinkedIn Profile', 'url'), field('GitHub'), field('Website'),
      field('School'), field('Degree'), field('Discipline / Major'), field('Expected graduation date'), field('GPA'), field('Current company'), field('Current title'),
      field('When can you start?'), field('Location (City)'),
    ]);
    expect(values).toEqual({
      'First Name': 'Ada', 'Last Name': 'Marie Lovelace', Email: 'ada@example.com', Phone: '555-0134', 'LinkedIn Profile': 'https://linkedin.com/in/ada', GitHub: 'https://github.com/ada', Website: 'https://ada.example.com',
      School: 'University of Texas', Degree: 'BSc', 'Discipline / Major': 'Mathematics', 'Expected graduation date': 'May 2026', GPA: '3.7', 'Current company': 'Globex', 'Current title': 'Data Analyst Intern',
      'When can you start?': 'June 2026', 'Location (City)': 'Austin, TX',
    });
  });

  it('answers yes or no only from a saved answer, and only when one choice plainly says it', () => {
    const { values, why } = plan([
      field('Are you legally authorized to work in the United States?', 'select', { options: ['Yes', 'No'] }),
      field('Will you now or in the future require sponsorship for a visa?', 'radio', { options: ['Yes', 'No'] }),
      field('Are you willing to relocate?', 'radio', { options: ['Yes', 'No'] }),
      field('Work authorization status', 'select', { options: ['US citizen', 'Permanent resident', 'Other'] }),
    ]);
    expect(values['Are you legally authorized to work in the United States?']).toBe('Yes');
    expect(values['Will you now or in the future require sponsorship for a visa?']).toBe('No');
    expect(values['Are you willing to relocate?']).toBeUndefined();
    expect(why['Are you willing to relocate?']).toMatch(/No answer saved/);
    expect(why['Work authorization status']).toMatch(/do not plainly say yes or no/);
  });

  it('leaves to the person what is theirs alone, and says why', () => {
    const { values, why, ask, attach } = plan([
      field('Gender', 'select', { options: ['Male', 'Female', 'Decline'] }), field('Are you a protected veteran?', 'radio', { options: ['Yes', 'No'] }), field('Race / Ethnicity', 'select'),
      field('Disability status', 'select'), field('Date of birth'), field('Social Security Number'), field('Password', 'other'), field('I agree to the privacy policy', 'checkbox'),
      field('Resume/CV', 'file'), field('Cover Letter', 'file'), field('How did you hear about us?'), field('Country', 'custom'), field('Favourite colour', 'text', { required: true }), field('Nickname you never told us', 'text'),
    ]);
    expect(Object.values(values).filter((v) => v !== undefined && v !== 'Ada')).toEqual([]);
    expect(why['Gender']).toMatch(/voluntary/);
    expect(why['Are you a protected veteran?']).toMatch(/voluntary/);
    expect(why['Social Security Number']).toMatch(/never holds a government number/);
    expect(why['I agree to the privacy policy']).toMatch(/agreement/);
    expect(why['Country']).toMatch(/choose it yourself/);
    expect(why['Favourite colour']).toMatch(/Not recognised/);
    // Only the resume is attached; what may be asked for and remembered is marked, and an agreement or a government number never is.
    expect(attach).toEqual(['Resume/CV']);
    expect(why['Cover Letter']).toMatch(/Attach this file yourself/);
    expect(ask).toMatchObject({ Gender: true, 'How did you hear about us?': true, 'Favourite colour': true, 'Social Security Number': false, 'I agree to the privacy policy': false, Password: false, 'Date of birth': false, Country: false, 'Cover Letter': false });
  });

  it('fills a question from the answer the person gave it before, and that answer comes first', () => {
    const saved = { 'Gender': 'Decline', 'How did you hear about us?': 'LinkedIn', 'Favourite colour': 'Green', 'Are you willing to relocate?': 'Yes', 'First Name': 'Addie', 'Social Security Number': '123', 'Veteran status': 'Not a veteran' };
    const { values, why, ask } = plan([
      field('Gender', 'select', { options: ['Male', 'Female', 'Decline'] }), field('How did you hear about us?'), field('Favourite colour'), field('Are you willing to relocate?', 'radio', { options: ['Yes', 'No'] }),
      field('First Name'), field('Social Security Number'), field('Veteran status', 'select', { options: ['I am a veteran', 'I am not a veteran'] }), field('Race', 'select', { options: ['A', 'B'] }),
    ], kit, saved);
    expect(values).toMatchObject({ Gender: 'Decline', 'How did you hear about us?': 'LinkedIn', 'Favourite colour': 'Green', 'Are you willing to relocate?': 'Yes', 'First Name': 'Addie' });
    // Never from a saved answer, whatever was saved.
    expect(values['Social Security Number']).toBeUndefined();
    // A saved answer that is not one of the choices is asked for again, not guessed.
    expect(values['Veteran status']).toBeUndefined();
    expect(why['Veteran status']).toMatch(/not among the choices/);
    expect(ask['Veteran status']).toBe(true);
    // A question about the person with no answer saved is never guessed.
    expect(values.Race).toBeUndefined();
  });

  it('uses a drafted answer only for the question it was drafted for, and none when the page matched no listing', () => {
    const fields = [field('Why are you interested in this role?', 'textarea'), field('Tell us about yourself', 'textarea'), field('Anything else?', 'textarea')];
    const withKit = plan(fields);
    expect(withKit.values['Why are you interested in this role?']).toBe('Because I like dashboards.');
    expect(withKit.why['Tell us about yourself']).toMatch(/No answer has been drafted/);
    expect(withKit.values['Anything else?']).toBeUndefined();
    const without = plan(fields.map((f) => ({ ...f })), null);
    expect(without.values['Why are you interested in this role?']).toBeUndefined();
    expect(without.why['Why are you interested in this role?']).toMatch(/no listing was matched/);
    // Contact details are still filled without a listing.
    expect(plan([field('Email', 'email')], null).values.Email).toBe('ada@example.com');
  });
});

describe('finding the listing a page belongs to', () => {
  const listing = (id: string, link: string, applyLink = '') => ({ id, link, applyLink }) as unknown as Listing;
  const held = [listing('a', 'https://boards.greenhouse.io/globex/jobs/4455667'), listing('b', 'https://jobs.lever.co/initech/0a1b2c3d-1111-2222-3333-444455556666', 'https://jobs.lever.co/initech/0a1b2c3d-1111-2222-3333-444455556666/apply'), listing('c', 'https://example.com/careers')];
  it('matches the same address, or the same job number on the same site', () => {
    expect(listingForPage(held, 'https://boards.greenhouse.io/globex/jobs/4455667?gh_src=x#app')?.id).toBe('a');
    expect(listingForPage(held, 'https://job-boards.greenhouse.io/globex/jobs/4455667/application')?.id).toBe('a');
    expect(listingForPage(held, 'https://jobs.lever.co/initech/0a1b2c3d-1111-2222-3333-444455556666/apply')?.id).toBe('b');
    expect(listingForPage(held, 'https://boards.greenhouse.io/globex/jobs/9999999')).toBeUndefined();
    expect(listingForPage(held, 'https://evil.example/jobs/4455667')).toBeUndefined();
    expect(listingForPage(held, 'not a url')).toBeUndefined();
  });
});

describe('pairing the browser helper', () => {
  it('makes one code, accepts only that code, and a new code ends the old one', async () => {
    let i = 0;
    const deps = { settings: memorySettings(), clock: () => new Date('2026-12-25T12:00:00Z'), installation: '00000000-0000-4000-8000-000000000001', random: () => `0000000${++i}-aaaa-4bbb-8ccc-dddddddddddd` };
    expect(await pairingMatches(deps, 'anything')).toBe(false);
    const code = await pairingCode(deps);
    expect(code).toMatch(/^[0-9a-f]{64}$/);
    expect(await pairingCode(deps)).toBe(code);
    expect(await pairingMatches(deps, code)).toBe(true);
    for (const wrong of [undefined, '', code.slice(1), `${code}0`, code.replace(/.$/, 'x')]) expect(await pairingMatches(deps, wrong)).toBe(false);
    const fresh = await newPairingCode(deps);
    expect(fresh).not.toBe(code);
    expect(await pairingMatches(deps, code)).toBe(false);
    expect(await pairingMatches(deps, fresh)).toBe(true);
  });
});

describe('answers given to the helper', () => {
  it('keeps one answer per question, newest first, and an empty answer forgets it', async () => {
    const deps = { settings: memorySettings(), clock: () => new Date('2026-12-25T12:00:00Z') };
    const owner = '00000000-0000-4000-8000-000000000001';
    await saveFormAnswers(deps, owner, [{ label: 'How did you hear about us? *', answer: ' LinkedIn ' }, { label: 'Gender', answer: 'Decline' }]);
    await saveFormAnswers(deps, owner, [{ label: 'how did you hear about us', answer: 'A friend' }, { label: '', answer: 'x' }]);
    expect((await listFormAnswers(deps, owner)).map((a) => [a.key, a.answer])).toEqual([['how did you hear about us', 'A friend'], ['gender', 'Decline']]);
    await saveFormAnswers(deps, owner, [{ label: 'Gender', answer: '' }]);
    expect((await listFormAnswers(deps, owner)).map((a) => a.key)).toEqual(['how did you hear about us']);
    // Another person's answers are their own.
    expect(await listFormAnswers(deps, '00000000-0000-4000-8000-000000000002')).toEqual([]);
  });
});
