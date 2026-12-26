import type { ApplicationKit, FormField, FormFillPlan, Listing } from '@ffr/records';

/**
 * RR-44: which of the person's details go in which field of an application
 * form. Worked out by rule on this computer, with no model: the form's field
 * labels come in, values for the fields that are plainly asked for go out.
 * Anything doubtful is left to the person and said so. Nothing here presses
 * a button or submits anything; the helper that places the values does not
 * either.
 */

const norm = (s: string) => s.toLowerCase().replace(/[^a-z0-9+#]+/g, ' ').trim();

/** Never filled and never asked for: the app does not hold these, and an agreement is the person's own act. */
const NEVER: [RegExp, string][] = [
  [/\b(date of birth|birth ?date|birthday|age)\b/, 'Not filled: your date of birth is not something the app keeps.'],
  [/\b(ssn|social security|national id|passport|driver s? licen[cs]e number|tax id)\b/, 'Not filled: the app never holds a government number.'],
  [/\b(password|passcode|security question)\b/, 'Not filled: the app never holds a password.'],
  [/\b(i agree|i acknowledge|i consent|i certify|i understand|terms|privacy policy|consent|acknowledg\w*|signature|sign here|e sign\w*)\b/, 'An agreement or signature: read it and answer it yourself.'],
];

/** Never guessed from the profile. Filled only with an answer the person gave the helper for this very question. */
const YOURS: [RegExp, string][] = [
  [/\b(gender|sex|pronouns?|race|ethnic\w*|hispanic|latino|veteran|disab\w*|sexual orientation|transgender|lgbtq?\w*)\b/, 'A voluntary question about you: answer it or leave it blank.'],
  [/\b(how did you hear|referr\w*|referred by|source)\b/, 'Yours to answer: how you found the job.'],
  [/\b(criminal|convict\w*|felony|background check|drug test|non ?compete)\b/, 'Yours to answer.'],
];

const RESUME_FILE = /\b(resume|cv|curriculum vitae)\b/;
const OTHER_FILE = /\b(cover letter|transcript|portfolio|writing sample|certificate)\b/;

/** How a drafted answer's question is recognised on a form. */
const OPEN_QUESTIONS: [string, RegExp][] = [
  ['whyCompany', /\bwhy\b.*\b(company|us|here|join|work (at|for|with))\b|\binterest\w* in (the )?(company|us|working (at|for|with))\b/],
  ['whyRole', /\bwhy\b.*\b(role|position|job|opportunity|apply\w*)\b|\binterest\w* in (this|the) (role|position|job|opportunity)\b|\bwhat (interests|excites|attracts) you\b/],
  ['about', /\b(tell us|tell me) about yourself\b|\babout you(rself)?\b|\bintroduce yourself\b|\bcover letter\b/],
  ['strengths', /\b(good|great|strong|right) fit\b|\bwhat makes you\b|\bwhy should we (hire|choose)\b|\bstrengths?\b|\bqualif\w* you\b/],
  ['example', /\b(describe|tell us about|share|give) (a|an|one)\b.*\b(project|experience|time|example|accomplishment|achievement)\b|\brelevant (project|experience)\b|\bproud(est)?\b/],
];

const yes = /^(yes|y|true|i am|i do|i will)\b/;
const no = /^(no|n|false|i am not|i do not|i don t|i will not|i won t)\b/;

/** The option that says yes or no, when exactly one does. */
function pickOption(options: string[], want: 'yes' | 'no'): string | undefined {
  const hits = options.filter((o) => (want === 'yes' ? yes : no).test(norm(o)));
  return hits.length === 1 ? hits[0] : undefined;
}

const linkTo = (links: string[], host: RegExp) => links.find((l) => host.test(l.toLowerCase())) ?? '';
const withScheme = (link: string) => (link === '' || /^https?:\/\//i.test(link) ? link : `https://${link}`);

interface Known {
  /** Text values by what a label asks for, most specific first. */
  text: [RegExp, string, string][];
  yesNo: [RegExp, 'yes' | 'no' | '', string][];
}

function known(kit: ApplicationKit): Known {
  const p = kit.profile;
  const d = kit.details;
  const name = (p?.contact.name ?? '').trim();
  const parts = name.split(/\s+/).filter(Boolean);
  const links = (p?.contact.links ?? []).map((l) => l.trim()).filter(Boolean);
  const linkedin = withScheme(linkTo(links, /linkedin\.com/));
  const github = withScheme(linkTo(links, /github\.com/));
  const other = withScheme(links.find((l) => !/linkedin\.com|github\.com/i.test(l)) ?? '');
  const school = p?.education[0];
  const job = p?.experience[0];
  const answer = (v: ApplicationKit['details']['authorizedToWork']): 'yes' | 'no' | '' => (v === 'yes' || v === 'no' ? v : '');
  return {
    text: [
      [/\bfirst name\b|\bgiven name\b|\bforename\b/, parts[0] ?? '', 'your profile'],
      [/\blast name\b|\bsurname\b|\bfamily name\b/, parts.length > 1 ? parts.slice(1).join(' ') : '', 'your profile'],
      [/\bpreferred (first )?name\b|\bnickname\b/, parts[0] ?? '', 'your profile'],
      [/\b(full|legal) name\b|^name$|^your name$/, name, 'your profile'],
      [/\be ?mail\b/, p?.contact.email ?? '', 'your profile'],
      [/\b(phone|mobile|cell|telephone)\b/, p?.contact.phone ?? '', 'your profile'],
      [/\blinkedin\b/, linkedin, 'your profile'],
      [/\bgithub\b/, github, 'your profile'],
      [/\b(website|portfolio|personal site|other (url|link))\b/, other, 'your profile'],
      [/\b(school|university|college|institution)\b/, school?.institution ?? '', 'your profile'],
      [/\b(degree|credential|qualification)\b/, school?.credential ?? '', 'your profile'],
      [/\b(major|discipline|field of study|area of study|course of study)\b/, school?.field ?? '', 'your profile'],
      [/\b(graduat\w*|expected completion|completion date)\b/, d.graduation || school?.endDate || '', d.graduation ? 'your saved answers' : 'your profile'],
      [/\b(gpa|grade point)\b/, d.gpa, 'your saved answers'],
      [/\b(current|most recent|present) (company|employer|organi[sz]ation)\b|^(company|employer)$/, job?.organization ?? '', 'your profile'],
      [/\b(current|most recent|present) (job )?(title|role|position)\b|^(job )?title$/, job?.title ?? '', 'your profile'],
      [/\b(salary|compensation|pay|rate)\b.*\b(expect\w*|desired|requirement\w*|range)\b|\b(desired|expected) (salary|compensation|pay)\b/, d.desiredPay, 'your saved answers'],
      [/\b(start date|available to start|availability|when can you start|earliest start|notice period)\b/, d.availableFrom, 'your saved answers'],
      [/\b(location|city|where are you (based|located)|current address|address)\b/, p?.contact.location ?? '', 'your profile'],
    ],
    yesNo: [
      [/\b(sponsor\w*|visa)\b/, answer(d.needsSponsorship), 'your saved answers'],
      [/\b(authori[sz]ed|eligible|legally|right) to work\b|\bwork authori[sz]ation\b|\blegally (authori[sz]ed|permitted|eligible)\b/, answer(d.authorizedToWork), 'your saved answers'],
      [/\brelocat\w*\b/, answer(d.willingToRelocate), 'your saved answers'],
    ],
  };
}

const TEXTUAL = new Set(['text', 'email', 'tel', 'url', 'textarea', 'search', 'number']);

export function planFormFill(
  kit: ApplicationKit | null,
  fields: FormField[],
  details: { profile: ApplicationKit['profile']; details: ApplicationKit['details'] },
  /** The person's answers to earlier forms' questions, by question key (see formAnswers.ts). */
  saved: Map<string, string> = new Map(),
): Pick<FormFillPlan, 'fills' | 'left' | 'attach'> {
  const source: ApplicationKit = kit ?? ({ profile: details.profile, details: details.details, answers: [] } as unknown as ApplicationKit);
  const k = known(source);
  const fills: FormFillPlan['fills'] = [];
  const left: FormFillPlan['left'] = [];
  const attach: string[] = [];
  const used = new Set<string>();
  const MINE = 'your saved answers to earlier forms';
  for (const field of fields.slice(0, 300)) {
    const label = norm(`${field.label} ${field.name}`);
    const shown = (field.label || field.name).slice(0, 200);
    if (label === '') continue;
    const leave = (why: string, ask: boolean) => left.push({ id: field.id, label: shown, why, ask });
    const never = NEVER.find(([test]) => test.test(label));
    if (never) { leave(never[1], false); continue; }
    if (field.type === 'file') {
      if (RESUME_FILE.test(label) && !OTHER_FILE.test(label) && attach.length < 5) attach.push(field.id);
      else leave('Attach this file yourself: only your resume is attached for you.', false);
      continue;
    }
    if (field.type === 'checkbox') { leave('A tick box: yours to tick.', false); continue; }
    if (field.type === 'custom') { leave('This kind of drop-down cannot be set for you: choose it yourself.', false); continue; }
    const choices = field.type === 'select' || field.type === 'radio';
    if (!choices && !TEXTUAL.has(field.type)) { if (field.required) leave('Not recognised: fill it in yourself.', false); continue; }

    // An answer the person gave for this very question comes before anything worked out from the profile.
    const mine = saved.get(norm(field.label));
    if (mine !== undefined && field.label.trim() !== '') {
      if (!choices) { fills.push({ id: field.id, value: mine.slice(0, 1500), from: MINE }); continue; }
      const option = field.options.find((o) => norm(o) === norm(mine));
      if (option) { fills.push({ id: field.id, value: option, from: MINE }); continue; }
      leave(`Your saved answer “${mine.slice(0, 60)}” is not among the choices here.`, true);
      continue;
    }
    const yours = YOURS.find(([test]) => test.test(label));
    if (yours) { leave(yours[1], true); continue; }

    const question = k.yesNo.find(([test]) => test.test(label));
    if (question) {
      const [, want, from] = question;
      if (want === '') { leave('No answer saved for this yet.', true); continue; }
      if (choices) {
        const option = pickOption(field.options, want);
        if (option) fills.push({ id: field.id, value: option, from });
        else leave(`Your saved answer is “${want}”, but the choices here do not plainly say yes or no.`, true);
      } else {
        fills.push({ id: field.id, value: want === 'yes' ? 'Yes' : 'No', from });
      }
      continue;
    }

    if (field.type === 'textarea' || (field.type === 'text' && label.length > 40)) {
      const open = OPEN_QUESTIONS.find(([, test]) => test.test(label));
      const drafted = open ? (source.answers ?? []).find((a) => a.id === open[0])?.answer.trim() : undefined;
      if (open && drafted) { fills.push({ id: field.id, value: drafted, from: 'your drafted answers for this listing' }); continue; }
      // An answer to an open question belongs to one job, so it is not asked for and kept for every form.
      if (open) { leave(kit ? 'No answer has been drafted for this listing yet: draft it on the application kit.' : 'An open question: no listing was matched to this page, so there is no drafted answer.', false); continue; }
    }

    if (field.type === 'radio') { leave('Not recognised.', true); continue; }
    const match = k.text.find(([test]) => test.test(label));
    if (!match) { if (field.required || field.type === 'select') leave('Not recognised.', true); continue; }
    const [test, value, from] = match;
    if (value.trim() === '') { leave(`Nothing saved for this in ${from}.`, true); continue; }
    if (field.type === 'select') {
      // A list of choices is only set when one choice is exactly the value.
      const option = field.options.find((o) => norm(o) === norm(value));
      if (option) fills.push({ id: field.id, value: option, from });
      else leave(`None of the choices is exactly “${value.slice(0, 60)}”.`, true);
      continue;
    }
    // The same detail is not typed into two differently worded fields, except a name or e-mail asked for twice.
    const key = `${test.source}`;
    if (used.has(key) && !/name|mail/.test(test.source)) { leave('Looks like a repeat of a field already filled: check it.', true); continue; }
    used.add(key);
    fills.push({ id: field.id, value: value.slice(0, 1500), from });
  }
  return { fills, left: left.slice(0, 300), attach };
}

const idsIn = (url: string) => [...url.matchAll(/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}|\d{6,}/gi)].map((m) => m[0].toLowerCase());
const bare = (url: string) => {
  try {
    const u = new URL(url);
    return `${u.hostname.replace(/^www\./, '')}${u.pathname.replace(/\/(apply|application)\/?$/i, '').replace(/\/+$/, '')}`.toLowerCase();
  } catch {
    return '';
  }
};

/** The listing held that the page being viewed belongs to: the same address, or the same job number in the address. */
export function listingForPage(listings: Listing[], url: string): Listing | undefined {
  const page = bare(url);
  if (page === '') return undefined;
  const links = (l: Listing) => [l.applyLink, l.link].filter((x) => x !== '');
  const exact = listings.find((l) => links(l).some((link) => bare(link) === page));
  if (exact) return exact;
  const ids = idsIn(url);
  if (ids.length === 0) return undefined;
  const host = page.split('/')[0]!.split('.').slice(-2).join('.');
  const byId = listings.filter((l) => links(l).some((link) => bare(link).split('/')[0]!.endsWith(host) && idsIn(link).some((id) => ids.includes(id))));
  return byId.length === 1 ? byId[0] : undefined;
}
