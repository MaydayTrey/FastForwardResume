import type { z } from 'zod';
import { CoreError } from '../errors.ts';
import type { Clock, OwnerId } from '../ports.ts';
import { ModelFailure } from './ports.ts';
import type { Effort, ModelCallKey, ModelCallRepository, ModelProvider, ModelResponse } from './ports.ts';

/**
 * A model task: one question with a declared input and output shape.
 * Raise promptVersion when the wording changes and schemaVersion when either
 * shape changes; stored results from older versions are then not reused.
 */
export interface ModelTask<I, O> {
  name: string;
  promptVersion: number;
  schemaVersion: number;
  input: z.ZodType<I>;
  output: z.ZodType<O>;
  system: string;
  /** Builds the prompt from the input: only the fields the task needs. */
  prompt(input: I): string;
  maxTokens: number;
  effort: Effort;
}

export interface ModelDeps {
  provider: ModelProvider;
  calls: ModelCallRepository;
  /** Whether this owner has read the current notice of what leaves the machine. */
  consent(ownerId: OwnerId): Promise<boolean>;
  apiKey(ownerId: OwnerId): Promise<string | undefined>;
  clock: Clock;
  newId(): string;
  model: string;
}

export interface ModelResult<O> {
  output: O;
  /** True when a stored result was reused and no call was made. */
  reused: boolean;
}

export const MAX_ATTEMPTS = 3;

/** JSON with object keys in a fixed order, so equal inputs hash equally. */
export function canonicalJson(value: unknown): string {
  if (Array.isArray(value)) return `[${value.map(canonicalJson).join(',')}]`;
  if (value !== null && typeof value === 'object') {
    const entries = Object.entries(value as Record<string, unknown>)
      .filter(([, v]) => v !== undefined)
      .sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0));
    return `{${entries.map(([k, v]) => `${JSON.stringify(k)}:${canonicalJson(v)}`).join(',')}}`;
  }
  return JSON.stringify(value);
}

async function sha256(textToHash: string): Promise<string> {
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(textToHash));
  return [...new Uint8Array(digest)].map((b) => b.toString(16).padStart(2, '0')).join('');
}

const FAILURE_MESSAGES = {
  key_rejected: ['api_key_rejected', 'The model provider rejected your API key. Check it in Setup.'],
  out_of_credit: ['model_out_of_credit', 'Your model provider account has no credit available for this request.'],
  rate_limited: ['model_rate_limited', 'The model provider is limiting requests right now. Try again in a minute.'],
  refused: ['model_refused', 'The model declined this request.'],
  unavailable: ['model_unavailable', 'The model provider could not be reached. Check your connection and try again.'],
} as const;

/**
 * The one way the application calls a model (RR-49).
 *
 * - The input and output are validated against the task's schemas.
 * - A result already stored for the same task, versions, model and input is reused.
 * - Output that fails validation is discarded and the call repeated; it is never passed on.
 * - Nothing is sent until the owner has confirmed the current privacy notice.
 * - Each call is stateless: it carries only this task's prompt, no history.
 */
export async function runModelTask<I, O>(
  deps: ModelDeps,
  ownerId: OwnerId,
  task: ModelTask<I, O>,
  rawInput: I,
): Promise<ModelResult<O>> {
  const input = task.input.parse(rawInput);
  const key: ModelCallKey = {
    task: task.name,
    promptVersion: task.promptVersion,
    schemaVersion: task.schemaVersion,
    model: deps.model,
    inputHash: await sha256(canonicalJson(input)),
  };

  const stored = await deps.calls.find(ownerId, key);
  if (stored) {
    const valid = task.output.safeParse(stored.output);
    if (valid.success) return { output: valid.data, reused: true };
  }

  if (!(await deps.consent(ownerId))) {
    throw new CoreError(
      'notice_not_acknowledged',
      'Read and confirm "What leaves this computer" in Setup before using analysis features.',
    );
  }
  const apiKey = await deps.apiKey(ownerId);
  if (!apiKey) throw new CoreError('api_key_missing', 'Add your API key in Setup before using analysis features.');

  const request = {
    apiKey,
    model: deps.model,
    system: task.system,
    prompt: task.prompt(input),
    schema: task.output,
    maxTokens: task.maxTokens,
    effort: task.effort,
  };

  let inputTokens = 0;
  let outputTokens = 0;
  for (let attempt = 1; attempt <= MAX_ATTEMPTS; attempt++) {
    let response: ModelResponse;
    try {
      response = await deps.provider.complete(request);
    } catch (err) {
      if (!(err instanceof ModelFailure)) throw err;
      if (err.kind === 'invalid_output') continue;
      const [code, message] = FAILURE_MESSAGES[err.kind];
      throw new CoreError(code, message);
    }
    inputTokens += response.inputTokens;
    outputTokens += response.outputTokens;

    const valid = task.output.safeParse(response.output);
    if (!valid.success) continue;

    await deps.calls.save(ownerId, {
      ...key,
      id: deps.newId(),
      output: valid.data,
      answeredBy: response.model,
      inputTokens,
      outputTokens,
      attempts: attempt,
      createdAt: deps.clock(),
    });
    return { output: valid.data, reused: false };
  }

  throw new CoreError(
    'model_output_invalid',
    `The model did not return a usable answer after ${MAX_ATTEMPTS} attempts. Try again.`,
  );
}
