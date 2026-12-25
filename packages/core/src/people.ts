import { CoreError } from './errors.ts';
import type { Clock, Owner, OwnerId, OwnerRepository, SecretStore, SettingsRepository } from './ports.ts';

/**
 * RR-52: more than one person in one installation. A person is an owner:
 * every record already carries an owner identifier, so each person's resume,
 * target, listings, tracker and saved answers are apart by construction.
 * Which person is current is kept in the first owner's settings. Keys belong
 * to the installation, not to a person (`sharedSecrets`).
 */
const ACTIVE_KEY = 'activePerson';
export const MAX_PEOPLE = 12;

export interface Person {
  id: OwnerId;
  name: string;
  current: boolean;
}

export interface PeopleDeps {
  owners: OwnerRepository;
  settings: SettingsRepository;
  clock: Clock;
  newId(): string;
}

async function firstOwner(owners: OwnerRepository): Promise<Owner> {
  const first = await owners.findFirst();
  if (!first) throw new CoreError('not_found', 'This installation has not been set up yet.');
  return first;
}

/** Whose data requests are for right now. Falls back to the first person if the remembered one is gone. */
export async function activeOwner(deps: Pick<PeopleDeps, 'owners' | 'settings'>): Promise<Owner> {
  const first = await firstOwner(deps.owners);
  const kept = await deps.settings.get(first.id, ACTIVE_KEY);
  if (typeof kept !== 'string' || kept === first.id) return first;
  return (await deps.owners.list()).find((o) => o.id === kept) ?? first;
}

export async function listPeople(deps: Pick<PeopleDeps, 'owners' | 'settings'>): Promise<Person[]> {
  const [all, active] = await Promise.all([deps.owners.list(), activeOwner(deps)]);
  return all.map((o, i) => ({ id: o.id, name: o.name?.trim() || `Person ${i + 1}`, current: o.id === active.id }));
}

async function cleanName(deps: Pick<PeopleDeps, 'owners' | 'settings'>, name: string, except?: OwnerId): Promise<string> {
  const clean = name.replace(/\s+/g, ' ').trim();
  if (clean.length < 1 || clean.length > 60) throw new CoreError('invalid_settings', 'Give a name of 1 to 60 characters.');
  const taken = (await listPeople(deps)).some((p) => p.id !== except && p.name.toLowerCase() === clean.toLowerCase());
  if (taken) throw new CoreError('invalid_settings', `There is already someone called ${clean}.`);
  return clean;
}

export async function switchPerson(deps: Pick<PeopleDeps, 'owners' | 'settings' | 'clock'>, id: OwnerId): Promise<Person[]> {
  const first = await firstOwner(deps.owners);
  if (!(await deps.owners.list()).some((o) => o.id === id)) throw new CoreError('not_found', 'No such person.');
  await deps.settings.set(first.id, ACTIVE_KEY, id, deps.clock());
  return listPeople(deps);
}

/** Adds a person with nothing of their own yet, and makes them current. */
export async function addPerson(deps: PeopleDeps, name: string): Promise<Person[]> {
  if ((await deps.owners.list()).length >= MAX_PEOPLE) throw new CoreError('invalid_settings', `This installation holds at most ${MAX_PEOPLE} people.`);
  const clean = await cleanName(deps, name);
  const id = deps.newId();
  await deps.owners.create({ id, createdAt: deps.clock(), name: clean });
  return switchPerson(deps, id);
}

export async function renamePerson(deps: Pick<PeopleDeps, 'owners' | 'settings'>, id: OwnerId, name: string): Promise<Person[]> {
  if (!(await deps.owners.list()).some((o) => o.id === id)) throw new CoreError('not_found', 'No such person.');
  await deps.owners.setName(id, await cleanName(deps, name, id));
  return listPeople(deps);
}

/** Keys are the installation's: whoever is current, they are read and written under the first owner. */
export function sharedSecrets(secrets: SecretStore, installation: OwnerId): SecretStore {
  return {
    get: (_owner, name) => secrets.get(installation, name),
    set: (_owner, name, secret) => secrets.set(installation, name, secret),
    delete: (_owner, name) => secrets.delete(installation, name),
    location: () => secrets.location(),
  };
}
