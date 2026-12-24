import { TargetInputSchema } from '@ffr/records';
import type { Target, TargetInput } from '@ffr/records';
import { CoreError } from '../errors.ts';
import { runModelTask } from '../model/runModelTask.ts';
import type { ModelDeps } from '../model/runModelTask.ts';
import type { Clock, OwnerId } from '../ports.ts';
import { discoverTitlesTask } from './discoverTitlesTask.ts';
import type { TargetRepository } from './ports.ts';

export interface TargetDeps {
  targets: TargetRepository;
  clock: Clock;
}

export function getTarget(deps: TargetDeps, ownerId: OwnerId): Promise<Target | undefined> {
  return deps.targets.get(ownerId);
}

const sameText = (a: string, b: string) => a.trim().toLowerCase() === b.trim().toLowerCase();

/**
 * RR-4: record the job the user wants. Alternate titles depend on the title,
 * level and employment type, so changing any of those clears them.
 */
export async function saveTarget(deps: TargetDeps, ownerId: OwnerId, rawInput: TargetInput): Promise<Target> {
  const input = TargetInputSchema.parse(rawInput);
  const arrangements = [...new Set(input.arrangements)];
  const previous = await deps.targets.get(ownerId);
  const sameRole =
    previous !== undefined &&
    sameText(previous.title, input.title) &&
    previous.level === input.level &&
    previous.employmentType === input.employmentType;
  const target: Target = {
    ...input,
    arrangements,
    suggestedTitles: sameRole ? previous.suggestedTitles : [],
    chosenTitles: sameRole ? previous.chosenTitles : [],
    updatedAt: deps.clock().toISOString(),
  };
  await deps.targets.save(ownerId, target);
  return target;
}

async function requireTarget(deps: TargetDeps, ownerId: OwnerId): Promise<Target> {
  const target = await deps.targets.get(ownerId);
  if (!target) throw new CoreError('no_target', 'Describe the job you want first.');
  return target;
}

/** RR-6: find the other titles the target job goes by. Choices still on the new list are kept. */
export async function discoverTitles(deps: TargetDeps, model: ModelDeps, ownerId: OwnerId): Promise<Target> {
  const target = await requireTarget(deps, ownerId);
  const { output } = await runModelTask(model, ownerId, discoverTitlesTask, {
    title: target.title,
    level: target.level,
    employmentType: target.employmentType,
  });
  const seen = new Set<string>([target.title.trim().toLowerCase()]);
  const suggestedTitles = output.titles.filter((s) => {
    const key = s.title.trim().toLowerCase();
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  });
  const updated: Target = {
    ...target,
    suggestedTitles,
    chosenTitles: target.chosenTitles.filter((chosen) => suggestedTitles.some((s) => s.title === chosen)),
    updatedAt: deps.clock().toISOString(),
  };
  await deps.targets.save(ownerId, updated);
  return updated;
}

/** RR-7: save which alternate titles to pursue. They drive the listing search. */
export async function chooseTitles(deps: TargetDeps, ownerId: OwnerId, titles: string[]): Promise<Target> {
  const target = await requireTarget(deps, ownerId);
  const offered = new Set(target.suggestedTitles.map((s) => s.title));
  const chosen = [...new Set(titles)];
  if (chosen.some((title) => !offered.has(title))) {
    throw new CoreError('unknown_title', 'One of those titles is not on the list. Reload and choose again.');
  }
  const updated: Target = { ...target, chosenTitles: chosen, updatedAt: deps.clock().toISOString() };
  await deps.targets.save(ownerId, updated);
  return updated;
}

/** Every title the listing search should cover: the target itself, then the chosen alternates. */
export function titlesToSearch(target: Target): string[] {
  return [target.title, ...target.chosenTitles];
}
