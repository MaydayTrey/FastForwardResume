import type { Clock, Owner, OwnerRepository } from './ports.ts';

/**
 * The local application has one user, but every record still carries an owner.
 * This returns that owner, creating it on first run.
 */
export async function ensureLocalOwner(
  owners: OwnerRepository,
  clock: Clock,
  newId: () => string,
): Promise<Owner> {
  const existing = await owners.findFirst();
  if (existing) return existing;
  const owner: Owner = { id: newId(), createdAt: clock() };
  await owners.create(owner);
  return owner;
}
