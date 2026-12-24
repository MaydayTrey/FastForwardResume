import type { Target } from '@ffr/records';
import type { OwnerId } from '../ports.ts';

/** One target per owner in this release. */
export interface TargetRepository {
  get(ownerId: OwnerId): Promise<Target | undefined>;
  save(ownerId: OwnerId, target: Target): Promise<void>;
}
