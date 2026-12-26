import { FormAnswerSchema, MAX_FORM_ANSWERS } from '@ffr/records';
import type { FormAnswer } from '@ffr/records';
import { z } from 'zod';
import type { Clock, OwnerId, SettingsRepository } from '../ports.ts';

/**
 * Answers the person typed into the browser helper for questions it could not
 * fill, kept per person and matched on the question's wording, so the same
 * question is filled next time. Held on this computer only; never sent to the
 * model. An agreement, a signature, a password or a government number is
 * never kept (the fill plan does not ask for those).
 */
const KEY = 'formAnswers';
const Stored = z.object({ answers: z.array(FormAnswerSchema).max(MAX_FORM_ANSWERS) });

export const questionKey = (label: string) => label.toLowerCase().replace(/[^a-z0-9+#]+/g, ' ').trim().slice(0, 400);

type Deps = { settings: SettingsRepository; clock: Clock };

export async function listFormAnswers(deps: Pick<Deps, 'settings'>, ownerId: OwnerId): Promise<FormAnswer[]> {
  const stored = Stored.safeParse(await deps.settings.get(ownerId, KEY));
  return stored.success ? stored.data.answers : [];
}

/** Keeps each answer under its question, newest first; an empty answer forgets the question. */
export async function saveFormAnswers(deps: Deps, ownerId: OwnerId, input: { label: string; answer: string }[]): Promise<FormAnswer[]> {
  let answers = await listFormAnswers(deps, ownerId);
  const at = deps.clock().toISOString();
  for (const item of input) {
    const key = questionKey(item.label);
    if (key === '') continue;
    answers = answers.filter((a) => a.key !== key);
    const answer = item.answer.trim().slice(0, 1500);
    if (answer !== '') answers.unshift({ key, label: item.label.trim().slice(0, 400), answer, savedAt: at });
  }
  answers = answers.slice(0, MAX_FORM_ANSWERS);
  await deps.settings.set(ownerId, KEY, { answers }, deps.clock());
  return answers;
}
