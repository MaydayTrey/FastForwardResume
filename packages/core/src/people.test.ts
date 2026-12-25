import { describe, expect, it } from 'vitest';
import { ensureLocalOwner } from './owner.ts';
import { activeOwner, addPerson, listPeople, MAX_PEOPLE, renamePerson, sharedSecrets, switchPerson } from './people.ts';
import { memoryOwners, memorySecrets, memorySettings } from './testing.ts';

const NOW = new Date('2026-12-26T12:00:00.000Z');
async function setup() {
  let n = 0;
  const deps = { owners: memoryOwners(), settings: memorySettings(), clock: () => NOW, newId: () => `00000000-0000-4000-8000-${String((n += 1)).padStart(12, '0')}` };
  const first = await ensureLocalOwner(deps.owners, deps.clock, deps.newId);
  return { deps, first };
}

describe('more than one person in one installation (RR-52)', () => {
  it('starts with one person, who is current', async () => {
    const { deps, first } = await setup();
    expect(await listPeople(deps)).toEqual([{ id: first.id, name: 'Person 1', current: true }]);
    expect((await activeOwner(deps)).id).toBe(first.id);
  });

  it('adds a person and makes them current; switching back is remembered', async () => {
    const { deps, first } = await setup();
    const people = await addPerson(deps, '  Sam   Rivera ');
    expect(people.map((p) => [p.name, p.current])).toEqual([['Person 1', false], ['Sam Rivera', true]]);
    const sam = people[1]!.id;
    expect((await activeOwner(deps)).id).toBe(sam);
    await switchPerson(deps, first.id);
    expect((await activeOwner(deps)).id).toBe(first.id);
    await expect(switchPerson(deps, '00000000-0000-4000-8000-999999999999')).rejects.toMatchObject({ code: 'not_found' });
  });

  it('keeps each person\'s settings apart', async () => {
    const { deps, first } = await setup();
    await deps.settings.set(first.id, 'investmentPlan', { hours: 5 }, NOW);
    const sam = (await addPerson(deps, 'Sam')).find((p) => p.current)!.id;
    expect(await deps.settings.get(sam, 'investmentPlan')).toBeUndefined();
    expect(await deps.settings.get(first.id, 'investmentPlan')).toEqual({ hours: 5 });
  });

  it('refuses a name already in use, an empty one, and more people than the limit', async () => {
    const { deps, first } = await setup();
    await addPerson(deps, 'Sam');
    await expect(addPerson(deps, 'sam')).rejects.toThrow(/already someone called/);
    await expect(addPerson(deps, '   ')).rejects.toThrow(/1 to 60/);
    await expect(renamePerson(deps, first.id, 'Sam')).rejects.toThrow(/already someone called/);
    expect((await renamePerson(deps, first.id, 'Trey'))[0]).toMatchObject({ name: 'Trey' });
    for (let i = 0; i < MAX_PEOPLE - 2; i += 1) await addPerson(deps, `Guest ${i}`);
    await expect(addPerson(deps, 'One too many')).rejects.toThrow(/at most/);
  });

  it('keeps keys with the installation, whoever is current', async () => {
    const { deps, first } = await setup();
    const secrets = sharedSecrets(memorySecrets(), first.id);
    const sam = (await addPerson(deps, 'Sam')).find((p) => p.current)!.id;
    await secrets.set(sam, 'anthropic', { value: 'k', savedAt: NOW.toISOString() } as never);
    expect(await secrets.get(first.id, 'anthropic')).toBeDefined();
    expect(await secrets.get(sam, 'anthropic')).toBeDefined();
  });
});
