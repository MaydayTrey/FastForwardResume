import { describe, expect, it } from 'vitest';
import { buildParserView } from './parserView.ts';

const view = (text: string) => buildParserView({ id: '00000000-0000-4000-8000-000000000001', kind: 'pdf', extractedText: text });
const ids = (text: string) => view(text).problems.map((p) => p.id);

const GOOD = [
  'Ada Lovelace',
  'Austin, TX | ada@example.com | (512) 555-0134 | linkedin.com/in/ada | https://github.com/ada',
  '',
  'Education',
  'University of Texas at Austin, BS Mathematics',
  'Aug 2023 - May 2027',
  '',
  'Experience',
  'Data Intern, Globex',
  'Jun 2025 - Aug 2025',
  '- Built weekly sales dashboards in SQL and Tableau used by forty account managers across three regions of the business.',
  '- Cleaned and joined customer records from two systems, cutting the time to produce the monthly report from days to hours.',
  '',
  'Projects',
  'Course planner, a web app that suggests a timetable from degree requirements, written in Python and React with two classmates.',
  '',
  'Skills',
  'SQL, Python, Tableau, Excel, React, Git, statistics, public speaking, technical writing, customer research, Spanish',
].join('\n');

describe('parser view (RR-14)', () => {
  it('recovers contact details, sections in order and dates from a clean resume', () => {
    const v = view(GOOD);
    expect(v.contact).toEqual({ name: 'Ada Lovelace', email: 'ada@example.com', phone: '(512) 555-0134', location: 'Austin, TX', links: ['linkedin.com/in/ada', 'https://github.com/ada'] });
    expect(v.sections.map((s) => [s.kind, s.heading, s.line])).toEqual([['education', 'Education', 4], ['experience', 'Experience', 8], ['projects', 'Projects', 14], ['skills', 'Skills', 17]]);
    expect(v.sections.every((s) => s.words > 0)).toBe(true);
    expect(v.missingSections).toEqual([]);
    expect(v.dates).toEqual([
      { text: 'Aug 2023 - May 2027', line: 6, section: 'Education' },
      { text: 'Jun 2025 - Aug 2025', line: 10, section: 'Experience' },
    ]);
    expect(v.problems).toEqual([]);
    expect(v.words).toBeGreaterThan(80);
  });

  it('reports what is missing, most serious first, each with a fix', () => {
    const v = view('Curriculum Vitae of a student\n' + 'I have done many things and studied several subjects at school over the years. '.repeat(8));
    expect(v.problems.map((p) => p.id)).toEqual(['no_email', 'no_headings', 'no_phone', 'no_name']);
    expect(v.problems.map((p) => p.severity)).toEqual(['high', 'high', 'medium', 'medium']);
    expect(v.problems.every((p) => p.fix.length > 20)).toBe(true);
    expect(v.missingSections).toEqual(['education', 'experience', 'skills']);
  });

  it('says a scan or image has almost no text', () => {
    expect(ids('Ada Lovelace\nada@example.com')).toContain('little_text');
  });

  it('accepts projects in place of experience, and names a missing skills section', () => {
    const noExperience = GOOD.replace('Experience\n', '').replace(/Skills\n.*$/, '');
    expect(ids(noExperience)).toEqual(['missing_skills']);
  });

  it('finds layout faults: columns, spaced letters, lost characters, a late email, mixed and missing dates', () => {
    expect(ids(GOOD.replace('Experience', 'E X P E R I E N C E'))).toContain('spaced_letters');
    expect(ids(GOOD.replace('Experience', 'W O R K'))).toContain('spaced_letters');
    expect(ids(GOOD.replace('- Built', '\uF0B7 Built'))).toContain('lost_characters');
    expect(ids(GOOD.replace('Jun 2025 - Aug 2025', '06/2025 - 08/2025'))).toContain('mixed_dates');
    expect(ids(GOOD.replace('Jun 2025 - Aug 2025', 'Last summer'))).toContain('no_experience_dates');
    const columns = GOOD.split('\n').map((l) => (l.startsWith('- ') || l.includes(',') ? `${l.slice(0, 20)}      ${l.slice(20)}` : l)).join('\n');
    expect(ids(columns)).toContain('columns');
    const late = GOOD.replace(' | ada@example.com', '') + '\n\n\n' + 'filler line\n'.repeat(4) + 'ada@example.com';
    expect(ids(late)).toContain('contact_late');
    expect(ids(GOOD.replace('Projects', 'THINGS I BUILT'))).toContain('unknown_headings');
  });

  it('keeps every value within the limits of its record', () => {
    const v = view(`${GOOD}\n${'Jan 2020 - Feb 2021\n'.repeat(200)}`);
    expect(v.dates).toHaveLength(80);
  });
});
