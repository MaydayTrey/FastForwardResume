import { describe, expect, it } from 'vitest';
import { applyFixes, variantResumeText } from '../variants/roadmap.ts';
import { wholeSentence } from './sentence.ts';

// As a PDF gives it: sentences wrapped across lines, bullets continued on the next line.
const RESUME = [
  'Summary',
  'Business Development Representative with two years of remote experience prospecting for a US web development',
  'agency. Seeking a BDR or Account Executive role with a Philippine-based team serving US accounts.',
  '',
  'Experience',
  'Business Development Representative, Acme Web',
  'August 2025 – September 2026',
  '• Owned top-of-funnel pipeline for a US-based agency serving small business owners, prospecting by cold',
  'email and LinkedIn.',
  '• Supported deals with an average contract value of $800 to $2,500 USD.',
  '',
  'Skills',
  'HubSpot, Apollo',
].join('\n');

describe('placing a fix in a resume read from a PDF', () => {
  it('widens a few quoted words to the whole sentence, across a wrapped line', () => {
    expect(wholeSentence(RESUME, 'two years of remote experience')).toBe('Business Development Representative with two years of remote experience prospecting for a US web development agency.');
    expect(wholeSentence(RESUME, 'Philippine-based team')).toBe('Seeking a BDR or Account Executive role with a Philippine-based team serving US accounts.');
    expect(wholeSentence(RESUME, 'Owned top-of-funnel pipeline')).toBe('Owned top-of-funnel pipeline for a US-based agency serving small business owners, prospecting by cold email and LinkedIn.');
    expect(wholeSentence(RESUME, 'web development\nagency')).toContain('two years');
    expect(wholeSentence(RESUME, 'words that are not there')).toBe('');
    // A heading or a short line is not run into its neighbours.
    expect(wholeSentence(RESUME, 'Acme Web')).toBe('Business Development Representative, Acme Web');
  });

  it('replaces the whole sentence with a rewording, leaving no half of the old one behind', () => {
    const text = applyFixes(RESUME, [{ kind: 'reword', quote: 'two years of remote experience prospecting', text: 'Business Development Representative with one year of remote experience prospecting for a US web development agency.' }]);
    expect(text).toContain('Summary\nBusiness Development Representative with one year of remote experience prospecting for a US web development agency. Seeking a BDR');
    expect(text).not.toContain('two years');
    expect(text.match(/Business Development Representative with/g)).toHaveLength(1);
  });

  it('puts a line of evidence under the whole bullet it supports, never inside it', () => {
    const text = applyFixes(RESUME, [{ kind: 'evidence', quote: 'Owned top-of-funnel pipeline for a US-based agency', text: 'Booked 12 meetings a month from 600 emails.' }]);
    expect(text).toContain('prospecting by cold\nemail and LinkedIn.\n- Booked 12 meetings a month from 600 emails.\n• Supported deals');
  });

  it('puts evidence with nothing to sit under into the experience section, and applies several fixes together', () => {
    const text = applyFixes(RESUME, [
      { kind: 'evidence', quote: '', text: 'Made 200 calls for a volunteer campaign.' },
      { kind: 'reword', quote: 'Seeking a BDR or Account Executive role with a Philippine-based team', text: 'Seeking a BDR role with a US team.' },
      { kind: 'reword', quote: 'nowhere in the text', text: 'dropped' },
    ]);
    expect(text).toContain('agency. Seeking a BDR role with a US team.\n\nExperience');
    expect(text).toContain('$800 to $2,500 USD.\n- Made 200 calls for a volunteer campaign.\n\nSkills');
    expect(text).not.toContain('dropped');
  });

  it('shows the readers a planned line as it would read once done, not with a blank in it', () => {
    const text = variantResumeText(RESUME, { additions: [{ field: 'project', line: 'Calling campaign: [number] calls, [number] meetings', readAs: 'Calling campaign: 220 calls, 9 meetings' }, { field: 'skill', line: 'Salesforce', readAs: '' }] });
    expect(text).toContain('- Calling campaign: 220 calls, 9 meetings');
    expect(text).not.toContain('[number]');
    expect(text).toContain('HubSpot, Apollo\nSalesforce');
  });
});
