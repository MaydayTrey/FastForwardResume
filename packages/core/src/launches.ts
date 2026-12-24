import { z } from 'zod';
import type { Clock, OwnerId, SettingsRepository } from './ports.ts';

const KEY = 'launchCount';
const CountSchema = z.number().int().nonnegative();

export async function getLaunchCount(settings: SettingsRepository, ownerId: OwnerId): Promise<number> {
  const parsed = CountSchema.safeParse(await settings.get(ownerId, KEY));
  return parsed.success ? parsed.data : 0;
}

/** Called once each time a shell starts against this owner's data. */
export async function recordLaunch(settings: SettingsRepository, clock: Clock, ownerId: OwnerId): Promise<number> {
  const next = (await getLaunchCount(settings, ownerId)) + 1;
  await settings.set(ownerId, KEY, next, clock());
  return next;
}
