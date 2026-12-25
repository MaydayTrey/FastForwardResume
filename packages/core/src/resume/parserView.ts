import type { ParseProblem, ParserView, Resume, ResumeSectionKind } from '@ffr/records';
import { CoreError } from '../errors.ts';
import type { OwnerId } from '../ports.ts';
import type { ResumeRepository } from './ports.ts';

/**
 * RR-14: what a plain parser recovers from the resume's text. Applicant
 * tracking systems read a resume much as this does: top to bottom, finding
 * fields by pattern and sections by their headings. Rules only; no model.
 */

const HEADINGS: Record<Exclude<ResumeSectionKind, 'other'>, string[]> = {
  summary: ['summary', 'professional summary', 'objective', 'career objective', 'profile', 'about', 'about me', 'summary of qualifications'],
  education: ['education', 'academic background', 'education and training', 'academics', 'academic history'],
  experience: [
    'experience', 'work experience', 'professional experience', 'employment', 'employment history', 'work history',
    'relevant experience', 'internships', 'internship experience', 'research experience', 'related experience',
  ],
  projects: ['projects', 'personal projects', 'academic projects', 'selected projects', 'technical projects', 'course projects', 'project experience'],
  skills: ['skills', 'technical skills', 'core competencies', 'skills and tools', 'technologies', 'skills and interests', 'key skills', 'relevant skills'],
  certifications: ['certifications', 'certificates', 'licenses and certifications', 'licences and certifications', 'certifications and licenses'],
};
const OTHER_HEADINGS = [
  'awards', 'honors', 'honors and awards', 'awards and honors', 'activities', 'leadership', 'leadership experience', 'volunteer',
  'volunteer experience', 'volunteering', 'publications', 'interests', 'languages', 'references', 'coursework', 'relevant coursework',
  'extracurricular activities', 'extracurriculars', 'leadership and activities', 'additional information', 'affiliations',
];
const STANDARD: Exclude<ResumeSectionKind, 'other'>[] = ['education', 'experience', 'skills'];
const SECTION_NAMES: Record<ResumeSectionKind, string> = {
  summary: 'Summary', education: 'Education', experience: 'Experience', projects: 'Projects', skills: 'Skills', certifications: 'Certifications', other: 'Other',
};

const key = (line: string) => line.toLowerCase().replace(/&/g, ' and ').replace(/[^a-z ]/g, ' ').replace(/\s+/g, ' ').trim();

function headingKind(line: string): ResumeSectionKind | undefined {
  const trimmed = line.trim();
  if (trimmed.length < 4 || trimmed.length > 40 || /[.,;]$/.test(trimmed)) return undefined;
  const k = key(trimmed);
  for (const kind of Object.keys(HEADINGS) as (keyof typeof HEADINGS)[]) if (HEADINGS[kind].includes(k)) return kind;
  return OTHER_HEADINGS.includes(k) ? 'other' : undefined;
}

/** A short line in capitals with no figures: probably a heading, though not a name a parser knows. */
const looksLikeHeading = (line: string) => {
  const t = line.trim();
  return t.length >= 4 && t.length <= 30 && t === t.toUpperCase() && /^[A-Z][A-Z &/-]+$/.test(t) && t.split(/\s+/).length <= 3;
};

const MONTH = '(?:jan(?:uary)?|feb(?:ruary)?|mar(?:ch)?|apr(?:il)?|may|june?|july?|aug(?:ust)?|sep(?:t(?:ember)?)?|oct(?:ober)?|nov(?:ember)?|dec(?:ember)?)';
const ONE_DATE = `(?:${MONTH}\\.?,? \\d{4}|\\d{1,2}/\\d{4}|(?:19|20)\\d{2})`;
const DATE = new RegExp(`\\b${ONE_DATE}(?:\\s*(?:-|–|—|to)\\s*(?:${ONE_DATE}|present|current|now))?`, 'gi');
const EMAIL = /[A-Za-z0-9._%+-]+@[A-Za-z0-9-]+(?:\.[A-Za-z0-9-]+)+/;
const PHONE = /(?:\+?1[\s.-]?)?\(?\b\d{3}\)?[\s.-]?\d{3}[\s.-]\d{4}\b/;
const LINK = /\b(?:https?:\/\/|www\.)[^\s|,;]+|\b(?:linkedin\.com\/in|github\.com)\/[^\s|,;]+/gi;
const PLACE = /\b([A-Z][A-Za-z.]+(?: [A-Z][A-Za-z.]+){0,2}),\s*([A-Z]{2})\b/;

/** The resume text without its email address and phone number, for readings that do not need them. */
export function withoutContact(text: string): string {
  return text.replace(new RegExp(EMAIL.source, 'g'), '[email]').replace(new RegExp(PHONE.source, 'g'), '[phone]');
}

/** Puts back the email addresses and phone numbers that `withoutContact` replaced, in order. */
export function restoreContact(original: string, masked: string): string {
  const emails = original.match(new RegExp(EMAIL.source, 'g')) ?? [];
  const phones = original.match(new RegExp(PHONE.source, 'g')) ?? [];
  let e = 0;
  let p = 0;
  return masked.replace(/\[email\]/g, () => emails[e++] ?? emails.at(-1) ?? '').replace(/\[phone\]/g, () => phones[p++] ?? phones.at(-1) ?? '');
}

const words = (text: string) => (text.match(/\S+/g) ?? []).length;

export function buildParserView(resume: Pick<Resume, 'id' | 'extractedText' | 'kind'>): ParserView {
  const text = resume.extractedText;
  const lines = text.split('\n');
  const totalWords = words(text);
  const problems: ParseProblem[] = [];
  const add = (id: string, severity: ParseProblem['severity'], problem: string, fix: string) => void problems.push({ id, severity, problem, fix });

  // ---- Sections ----
  const sections: ParserView['sections'] = [];
  const unknown: string[] = [];
  lines.forEach((line, index) => {
    const kind = headingKind(line);
    if (kind) sections.push({ kind, heading: line.trim().slice(0, 120), line: index + 1, words: 0 });
    else if (sections.length > 0 && looksLikeHeading(line) && unknown.length < 6) unknown.push(line.trim());
  });
  sections.forEach((section, i) => {
    const end = sections[i + 1]?.line ?? lines.length + 1;
    section.words = words(lines.slice(section.line, end - 1).join(' '));
  });
  const sectionAt = (line: number) => {
    let name = '';
    for (const s of sections) if (s.line <= line) name = s.heading;
    return name;
  };
  const found = new Set(sections.map((s) => s.kind));
  const missingSections = STANDARD.filter((kind) => !found.has(kind));

  // ---- Contact details ----
  const top = lines.slice(0, 12).join('\n');
  const email = EMAIL.exec(text)?.[0] ?? '';
  const phone = PHONE.exec(text)?.[0].trim() ?? '';
  const links = [...new Set((text.match(LINK) ?? []).map((l) => l.replace(/[).]+$/, '')))].filter((l) => !l.includes('@')).slice(0, 10).map((l) => l.slice(0, 300));
  const first = lines.find((l) => l.trim() !== '')?.trim() ?? '';
  const name = /^[A-Za-z][A-Za-z.'’-]*(?: [A-Za-z][A-Za-z.'’-]*){1,3}$/.test(first) && !headingKind(first) ? first.slice(0, 120) : '';
  const place = PLACE.exec(top);

  // ---- Dates ----
  const dates: ParserView['dates'] = [];
  const formats = new Set<string>();
  lines.forEach((line, index) => {
    for (const match of line.matchAll(DATE)) {
      // A year alone inside a sentence is rarely a date of study or work.
      if (/^(?:19|20)\d{2}$/.test(match[0]) && line.length > 90) continue;
      if (/^\d{1,2}\/\d{4}/.test(match[0])) formats.add('figures, such as 08/2024');
      else if (/^[a-z]/i.test(match[0])) formats.add('month names, such as Aug 2024');
      if (dates.length < 80) dates.push({ text: match[0].slice(0, 60), line: index + 1, section: sectionAt(index + 1) });
    }
  });

  // ---- Layout problems ----
  if (totalWords < 80) {
    add('little_text', 'high', `Only ${totalWords} words were recovered. The file may be a scan or an image, which a parser cannot read.`, 'Export the resume from a word processor as a text PDF or a DOCX, not as a picture or a printed scan. You should be able to select its text with the mouse.');
  }
  if (!email) add('no_email', 'high', 'No email address was found.', 'Put your email address in the body of the first page as plain text, not in a header, footer, text box or image.');
  else if (lines.findIndex((l) => l.includes(email)) > 14) {
    add('contact_late', 'medium', 'Your email address appears well below the top of the text. It was probably in a header, footer or side column, which some parsers skip or read last.', 'Move your name and contact details into the main body at the top of the first page.');
  }
  if (!phone) add('no_phone', 'medium', 'No phone number was found.', 'Write your phone number as plain text near your name, for example (555) 123-4567.');
  if (!name && totalWords >= 80) {
    add('no_name', 'medium', 'The first line of the text is not a name. A parser usually takes the first line as your name.', 'Make your name the first line of the document, on its own, with no title or icon beside it.');
  }
  if (sections.length === 0 && totalWords >= 80) {
    add('no_headings', 'high', 'No section headings were recognised, so a parser cannot tell your education from your experience.', 'Give each section a plain heading on its own line: Education, Experience, Projects, Skills.');
  } else {
    for (const kind of missingSections) {
      // A first-job resume may rightly have projects in place of experience.
      if (kind === 'experience' && found.has('projects')) continue;
      add(`missing_${kind}`, 'medium', `No ${SECTION_NAMES[kind]} heading was found.`, `If you have a ${SECTION_NAMES[kind].toLowerCase()} section, title it "${SECTION_NAMES[kind]}" on a line of its own. Unusual titles are often not recognised.`);
    }
  }
  if (unknown.length > 0) {
    add('unknown_headings', 'low', `These lines look like section headings a parser may not recognise: ${unknown.join(', ')}.`.slice(0, 300), 'Where one of these is a section, rename it to a standard heading such as Experience, Projects, Skills or Education.');
  }
  if (lines.some((l) => /^(?:[A-Za-z] ){3,}[A-Za-z]$/.test(l.trim()))) {
    add('spaced_letters', 'high', 'A heading is written with a space between each letter (for example "E X P E R I E N C E"). A parser reads that as separate letters, not a word.', 'Remove the spaces between the letters. Use letter spacing in the font settings if you want the look.');
  }
  if (/[\uFFFD\uE000-\uF8FF]/.test(text)) {
    add('lost_characters', 'medium', 'Some characters could not be read. They are usually icons (phone, email, link symbols) or a decorative font.', 'Replace icons with words or leave them out, and use a standard font such as Arial, Calibri or Times New Roman.');
  }
  if (/[\uFB00-\uFB06]/.test(text)) {
    add('ligatures', 'low', 'Some letter pairs (such as "fi" and "fl") were saved as single joined characters, which can stop a keyword such as "certified" or "workflow" from matching.', 'Turn off ligatures in the font settings, or export the PDF again from a word processor with a standard font.');
  }
  const gapped = lines.filter((l) => /\S {3,}\S/.test(l)).length;
  if (gapped >= 5 && gapped >= lines.length * 0.1) {
    add('columns', 'medium', `${gapped} lines have wide gaps inside them. The resume probably uses columns or a table, and a parser reads straight across, mixing the two sides.`, 'Use a single column. Put dates on the same line as the job or school using a tab, or on the line below.');
  }
  if (lines.length < 12 && totalWords > 200) {
    add('lost_line_breaks', 'medium', 'The text came out as a few very long lines, so the breaks between entries were lost.', 'Export again as a text PDF or DOCX. If you pasted the text, paste it with its line breaks.');
  }
  const experience = sections.find((s) => s.kind === 'experience');
  if (experience && !dates.some((d) => d.section === experience.heading)) {
    add('no_experience_dates', 'high', `No dates were found under "${experience.heading}". Parsers use dates to work out how much experience you have.`, 'Give each job a start and end, written the same way each time, for example "Jun 2025 - Aug 2025".');
  }
  if (formats.size > 1) {
    add('mixed_dates', 'low', `Dates are written in more than one way: ${[...formats].join(' and ')}.`, 'Write every date the same way. "Aug 2024 - May 2025" is read reliably.');
  }
  if (totalWords > 1100) {
    add('long', 'low', `The resume has ${totalWords} words, which is usually more than two pages.`, 'For a first job, one page is expected. Cut older or less relevant entries.');
  }

  const order = { high: 0, medium: 1, low: 2 };
  return {
    resumeId: resume.id,
    characters: text.length,
    words: totalWords,
    lines: lines.length,
    contact: { name, email: email.slice(0, 200), phone: phone.slice(0, 60), location: place ? `${place[1]}, ${place[2]}`.slice(0, 120) : '', links },
    sections: sections.slice(0, 40),
    missingSections,
    dates,
    problems: problems.sort((a, b) => order[a.severity] - order[b.severity]).slice(0, 30),
  };
}

export async function getParserView(deps: { resumes: ResumeRepository }, ownerId: OwnerId, resumeId: string): Promise<ParserView> {
  const resume = await deps.resumes.get(ownerId, resumeId);
  if (!resume) throw new CoreError('not_found', 'That resume no longer exists.');
  return buildParserView(resume);
}
