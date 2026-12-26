import { describe, expect, it } from 'vitest';
import { proposeAlternativesTask } from './tasks.ts';

describe('alternatives are written as work done and counted', () => {
  const input = {
    target: { title: 'BDR', level: 'entry' as const, employmentType: 'full_time' as const },
    addition: { field: 'project' as const, name: 'Calling campaign', what: 'Call owners.', effortHours: 70 },
    covers: [{ id: 'c1', name: 'Cold Calling' }],
    fields: ['project' as const],
    existing: [],
    budgetHours: 200,
    rewrite: [{ id: 'a1x4', name: 'Full-cycle sale', what: 'Sell a small service.' }],
  };

  it('asks for blanks where figures go, a finished reading, and new lines for alternatives already held', () => {
    expect(proposeAlternativesTask.system).toContain('[number]');
    expect(proposeAlternativesTask.system).toContain('readAs');
    const prompt = proposeAlternativesTask.prompt(proposeAlternativesTask.input.parse(input));
    expect(prompt).toContain('<rewrite>\na1x4 | Full-cycle sale | Sell a small service.\n</rewrite>');
    expect(proposeAlternativesTask.prompt({ ...input, rewrite: [] })).not.toContain('<rewrite>');
  });
});

describe('bare lines are finished before a reading', () => {
  it('sends only the work and its hours, and asks for figures in keeping with them', async () => {
    const { finishLinesTask } = await import('./tasks.ts');
    const prompt = finishLinesTask.prompt({ target: { title: 'BDR', level: 'entry', employmentType: 'full_time' }, additions: [{ id: 'a1x4', field: 'project', name: 'Full-cycle sale', what: 'Sell a small service.', effortHours: 160 }] });
    expect(prompt).toContain('a1x4 | project | Full-cycle sale | 160 hours\n   Sell a small service.');
    expect(finishLinesTask.system).toContain('in keeping with the hours');
    expect(finishLinesTask.system).toContain('Never a made-up figure in line');
  });
});
