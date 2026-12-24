import type { z } from 'zod';
import type { OwnerId } from '../ports.ts';

export type Effort = 'low' | 'medium' | 'high';

export interface ModelRequest {
  apiKey: string;
  model: string;
  system: string;
  prompt: string;
  /** The shape the answer must have. The provider constrains the model to it. */
  schema: z.ZodType;
  maxTokens: number;
  effort: Effort;
}

export interface ModelResponse {
  /** Parsed JSON, not yet trusted: the core validates it against the schema. */
  output: unknown;
  /** The model that actually answered. */
  model: string;
  inputTokens: number;
  outputTokens: number;
}

export type ModelFailureKind =
  | 'invalid_output' // no usable JSON came back; worth another attempt
  | 'key_rejected'
  | 'out_of_credit'
  | 'rate_limited'
  | 'refused'
  | 'unavailable';

/** What a provider throws. Its message must never contain the API key. */
export class ModelFailure extends Error {
  readonly kind: ModelFailureKind;
  constructor(kind: ModelFailureKind, message: string) {
    super(message);
    this.name = 'ModelFailure';
    this.kind = kind;
  }
}

/** One stateless call to a language model. Implemented by a shell. */
export interface ModelProvider {
  complete(request: ModelRequest): Promise<ModelResponse>;
}

/** Identifies a result by everything that produced it. */
export interface ModelCallKey {
  task: string;
  promptVersion: number;
  schemaVersion: number;
  model: string;
  inputHash: string;
}

export interface ModelCallRecord extends ModelCallKey {
  id: string;
  output: unknown;
  /** The model that answered, which can differ from the one asked for. */
  answeredBy: string;
  inputTokens: number;
  outputTokens: number;
  attempts: number;
  createdAt: Date;
}

export interface ModelCallRepository {
  find(ownerId: OwnerId, key: ModelCallKey): Promise<ModelCallRecord | undefined>;
  save(ownerId: OwnerId, record: ModelCallRecord): Promise<void>;
}
