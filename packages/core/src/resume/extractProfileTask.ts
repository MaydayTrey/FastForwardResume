import { z } from 'zod';
import { MAX_RESUME_TEXT, ProfileSchema } from '@ffr/records';
import type { Profile } from '@ffr/records';
import type { ModelTask } from '../model/runModelTask.ts';

/** Reads a resume once into a structured profile (spec 5.5, "extract once"). */
export const extractProfileTask: ModelTask<{ resumeText: string }, Profile> = {
  name: 'resume.extractProfile',
  promptVersion: 1,
  schemaVersion: 1,
  input: z.object({ resumeText: z.string().min(1).max(MAX_RESUME_TEXT) }),
  output: ProfileSchema,
  maxTokens: 16000,
  effort: 'low',
  system: [
    'You convert the text of a resume into a structured record.',
    'Copy what the resume says. Do not invent, infer, improve or summarise beyond it.',
    'If the resume does not state something, use an empty string or an empty list.',
    'Keep the candidate\'s own wording for highlights and descriptions, one bullet per entry.',
    'Dates: copy them as written, for example "Aug 2024" or "Present".',
    'Education holds degrees and courses of study; certifications go in their own list.',
    'Work experience holds jobs and internships; personal, course and open-source work goes in projects.',
    'Skills: one entry per skill, with a short category such as "Languages", "Frameworks", "Tools" or "Other".',
    'Summary: only a summary or objective the resume itself contains.',
  ].join('\n'),
  prompt: ({ resumeText }) => `Resume text:\n\n<resume>\n${resumeText}\n</resume>`,
};
