import { describe, expect, it } from 'vitest';
import type { TargetInput, TitleSuggestion } from '@ffr/records';
import { memoryModelCalls, memoryTargets, scriptedProvider } from '../testing.ts';
import type { ModelDeps } from '../model/runModelTask.ts';
import { chooseTitles, discoverTitles, getTarget, saveTarget, titlesToSearch } from './target.ts';
import type { TargetDeps } from './target.ts';

const OWNER = 'owner-1';
const NOW = new Date('2026-12-24T12:00:00.000Z');

const INPUT: TargetInput = {
  title: 'Data Analyst',
  level: 'entry',
  employmentType: 'internship',
  arrangements: ['remote', 'hybrid'],
  location: '',
};

const suggestion = (title: string): TitleSuggestion => ({
  title,
  description: `What a ${title} does day to day.`,
  typicalSeniority: 'Students and recent graduates',
  differenceFromTarget: 'Same role, different name',
});

function setup(...replies: unknown[]) {
  const deps: TargetDeps = { targets: memoryTargets(), clock: () => NOW };
  const provider = scriptedProvider(...replies);
  let ids = 0;
  const model: ModelDeps = {
    provider,
    calls: memoryModelCalls(),
    consent: async () => true,
    apiKey: async () => 'test-key',
    clock: () => NOW,
    newId: () => `call-${++ids}`,
    model: 'model-a',
  };
  return { deps, provider, model };
}

describe('target job (RR-4)', () => {
  it('saves title, level, employment type, arrangements and optional location', async () => {
    const { deps } = setup();
    expect(await getTarget(deps, OWNER)).toBeUndefined();
    const target = await saveTarget(deps, OWNER, { ...INPUT, title: '  Data Analyst ', location: ' Austin, TX ' });
    expect(target).toMatchObject({ ...INPUT, location: 'Austin, TX', suggestedTitles: [], chosenTitles: [] });
    expect(await getTarget(deps, OWNER)).toEqual(target);
  });

  it('requires a title, a level, an employment type and at least one arrangement', async () => {
    const { deps } = setup();
    await expect(saveTarget(deps, OWNER, { ...INPUT, title: ' ' })).rejects.toThrow();
    await expect(saveTarget(deps, OWNER, { ...INPUT, arrangements: [] })).rejects.toThrow();
    await expect(saveTarget(deps, OWNER, { ...INPUT, level: 'expert' as never })).rejects.toThrow();
    await expect(saveTarget(deps, OWNER, { ...INPUT, employmentType: 'contract' as never })).rejects.toThrow();
  });

  it('accepts any combination of arrangements without duplicates', async () => {
    const { deps } = setup();
    const target = await saveTarget(deps, OWNER, { ...INPUT, arrangements: ['on_site', 'remote', 'on_site'] });
    expect(target.arrangements).toEqual(['on_site', 'remote']);
  });
});

describe('alternate titles (RR-6, RR-7)', () => {
  const REPLY = { titles: [suggestion('Business Intelligence Intern'), suggestion('data analyst'), suggestion('Analytics Intern'), suggestion('Analytics Intern')] };

  it('needs a target first', async () => {
    const { deps, model } = setup(REPLY);
    await expect(discoverTitles(deps, model, OWNER)).rejects.toMatchObject({ code: 'no_target' });
  });

  it('lists titles with description, seniority and difference, without the target or duplicates', async () => {
    const { deps, model, provider } = setup(REPLY);
    await saveTarget(deps, OWNER, INPUT);
    const target = await discoverTitles(deps, model, OWNER);

    expect(target.suggestedTitles.map((s) => s.title)).toEqual(['Business Intelligence Intern', 'Analytics Intern']);
    for (const s of target.suggestedTitles) {
      expect(s.description).not.toBe('');
      expect(s.typicalSeniority).not.toBe('');
      expect(s.differenceFromTarget).not.toBe('');
    }
    // Only the fields the task needs are sent: no arrangement, no location.
    expect(provider.requests[0]!.prompt).toBe('Target title: Data Analyst\nLevel: entry level, no prior professional experience\nEmployment type: internship');
  });

  it('saves the chosen titles to the target, and they drive the search', async () => {
    const { deps, model } = setup(REPLY);
    await saveTarget(deps, OWNER, INPUT);
    await discoverTitles(deps, model, OWNER);
    const target = await chooseTitles(deps, OWNER, ['Analytics Intern', 'Analytics Intern']);

    expect(target.chosenTitles).toEqual(['Analytics Intern']);
    expect((await getTarget(deps, OWNER))?.chosenTitles).toEqual(['Analytics Intern']);
    expect(titlesToSearch(target)).toEqual(['Data Analyst', 'Analytics Intern']);
  });

  it('refuses a title that was not offered', async () => {
    const { deps, model } = setup(REPLY);
    await saveTarget(deps, OWNER, INPUT);
    await discoverTitles(deps, model, OWNER);
    await expect(chooseTitles(deps, OWNER, ['Chief Data Officer'])).rejects.toMatchObject({ code: 'unknown_title' });
  });

  it('keeps titles when only arrangement or location changes, and clears them when the role changes', async () => {
    const { deps, model } = setup(REPLY);
    await saveTarget(deps, OWNER, INPUT);
    await discoverTitles(deps, model, OWNER);
    await chooseTitles(deps, OWNER, ['Analytics Intern']);

    const moved = await saveTarget(deps, OWNER, { ...INPUT, arrangements: ['on_site'], location: 'Boston, MA' });
    expect(moved.chosenTitles).toEqual(['Analytics Intern']);
    expect(moved.suggestedTitles).toHaveLength(2);

    const changed = await saveTarget(deps, OWNER, { ...INPUT, level: 'junior' });
    expect(changed.suggestedTitles).toEqual([]);
    expect(changed.chosenTitles).toEqual([]);
  });

  it('does not call the model twice for the same title, level and type', async () => {
    const { deps, model, provider } = setup(REPLY);
    await saveTarget(deps, OWNER, INPUT);
    await discoverTitles(deps, model, OWNER);
    await discoverTitles(deps, model, OWNER);
    expect(provider.requests).toHaveLength(1);
  });
});
