import { describe, expect, it } from 'vitest';
import { z } from 'zod';
import { CoreError } from '../errors.ts';
import { memoryModelCalls, scriptedProvider } from '../testing.ts';
import { ModelFailure } from './ports.ts';
import type { ModelProvider } from './ports.ts';
import { canonicalJson, MAX_ATTEMPTS, runModelTask } from './runModelTask.ts';
import type { ModelDeps, ModelTask } from './runModelTask.ts';

const OWNER = 'owner-1';
const NOW = new Date('2026-12-24T12:00:00.000Z');

const task: ModelTask<{ word: string; times: number }, { reason: string }> = {
  name: 'test.task',
  promptVersion: 1,
  schemaVersion: 1,
  input: z.object({ word: z.string(), times: z.number() }),
  output: z.object({ reason: z.string().max(20) }),
  system: 'system text',
  prompt: ({ word, times }) => `${word} x${times}`,
  maxTokens: 100,
  effort: 'low',
};

function deps(provider: ModelProvider, overrides: Partial<ModelDeps> = {}): ModelDeps & { calls: ReturnType<typeof memoryModelCalls> } {
  let ids = 0;
  return {
    provider,
    calls: memoryModelCalls(),
    consent: async () => true,
    apiKey: async () => 'test-key',
    clock: () => NOW,
    newId: () => `call-${++ids}`,
    model: 'model-a',
    ...overrides,
  } as ModelDeps & { calls: ReturnType<typeof memoryModelCalls> };
}

describe('typed model calls (RR-49)', () => {
  it('returns schema-validated output and records the call with its versions', async () => {
    const provider = scriptedProvider({ reason: 'because' });
    const d = deps(provider);
    const result = await runModelTask(d, OWNER, task, { word: 'hi', times: 2 });

    expect(result).toEqual({ output: { reason: 'because' }, reused: false });
    expect(provider.requests).toHaveLength(1);
    expect(provider.requests[0]).toMatchObject({ system: 'system text', prompt: 'hi x2', model: 'model-a', apiKey: 'test-key' });
    expect(d.calls.records[0]).toMatchObject({
      task: 'test.task',
      promptVersion: 1,
      schemaVersion: 1,
      model: 'model-a',
      attempts: 1,
      inputTokens: 100,
      outputTokens: 50,
      createdAt: NOW,
    });
    expect(d.calls.records[0]!.inputHash).toMatch(/^[0-9a-f]{64}$/);
  });

  it('sends only the task prompt: no history from earlier calls', async () => {
    const provider = scriptedProvider({ reason: 'a' });
    const d = deps(provider);
    await runModelTask(d, OWNER, task, { word: 'first', times: 1 });
    await runModelTask(d, OWNER, task, { word: 'second', times: 1 });
    expect(provider.requests[1]!.prompt).toBe('second x1');
    expect(JSON.stringify(provider.requests[1])).not.toContain('first');
  });

  it('retries when the output fails the schema and never passes the bad output on', async () => {
    const provider = scriptedProvider({ wrong: true }, { reason: 'this reason is far longer than twenty characters' }, { reason: 'ok' });
    const d = deps(provider);
    const result = await runModelTask(d, OWNER, task, { word: 'hi', times: 1 });
    expect(result.output).toEqual({ reason: 'ok' });
    expect(provider.requests).toHaveLength(3);
    expect(d.calls.records).toHaveLength(1);
    expect(d.calls.records[0]).toMatchObject({ attempts: 3, inputTokens: 300, outputTokens: 150 });
  });

  it('retries when the provider reports unusable output', async () => {
    const provider = scriptedProvider(new ModelFailure('invalid_output', 'cut off'), { reason: 'ok' });
    expect((await runModelTask(deps(provider), OWNER, task, { word: 'hi', times: 1 })).output).toEqual({ reason: 'ok' });
  });

  it('gives up after the attempt limit and stores nothing', async () => {
    const provider = scriptedProvider({ wrong: true });
    const d = deps(provider);
    await expect(runModelTask(d, OWNER, task, { word: 'hi', times: 1 })).rejects.toMatchObject({ code: 'model_output_invalid' });
    expect(provider.requests).toHaveLength(MAX_ATTEMPTS);
    expect(d.calls.records).toHaveLength(0);
  });

  it('reuses a stored result for the same input, whatever the key order', async () => {
    const provider = scriptedProvider({ reason: 'once' });
    const d = deps(provider);
    await runModelTask(d, OWNER, task, { word: 'hi', times: 2 });
    const again = await runModelTask(d, OWNER, task, { times: 2, word: 'hi' });
    expect(again).toEqual({ output: { reason: 'once' }, reused: true });
    expect(provider.requests).toHaveLength(1);
  });

  it('calls again when the input, a version, the model or the owner changes', async () => {
    const provider = scriptedProvider({ reason: 'x' });
    const d = deps(provider);
    const input = { word: 'hi', times: 2 };
    await runModelTask(d, OWNER, task, input);
    await runModelTask(d, OWNER, task, { ...input, times: 3 });
    await runModelTask(d, OWNER, { ...task, promptVersion: 2 }, input);
    await runModelTask(d, OWNER, { ...task, schemaVersion: 2 }, input);
    await runModelTask({ ...d, model: 'model-b' }, OWNER, task, input);
    await runModelTask(d, 'owner-2', task, input);
    expect(provider.requests).toHaveLength(6);
  });

  it('ignores a stored result that no longer fits the schema', async () => {
    const provider = scriptedProvider({ reason: 'fresh' });
    const d = deps(provider);
    await runModelTask(d, OWNER, task, { word: 'hi', times: 1 });
    const stricter = { ...task, output: z.object({ reason: z.string().max(3) }) };
    await expect(runModelTask(d, OWNER, stricter, { word: 'hi', times: 1 })).rejects.toBeInstanceOf(CoreError);
    expect(provider.requests.length).toBeGreaterThan(1);
  });

  it('rejects input that does not match the task before calling the model', async () => {
    const provider = scriptedProvider({ reason: 'x' });
    await expect(runModelTask(deps(provider), OWNER, task, { word: 5 } as never)).rejects.toThrow();
    expect(provider.requests).toHaveLength(0);
  });

  it('asks for a key when none is set, without calling the model', async () => {
    const provider = scriptedProvider({ reason: 'x' });
    const d = deps(provider, { apiKey: async () => undefined });
    await expect(runModelTask(d, OWNER, task, { word: 'hi', times: 1 })).rejects.toMatchObject({ code: 'api_key_missing' });
    expect(provider.requests).toHaveLength(0);
  });

  it('sends nothing until the privacy notice has been confirmed', async () => {
    const provider = scriptedProvider({ reason: 'x' });
    const d = deps(provider, { consent: async () => false });
    await expect(runModelTask(d, OWNER, task, { word: 'hi', times: 1 })).rejects.toMatchObject({ code: 'notice_not_acknowledged' });
    expect(provider.requests).toHaveLength(0);
  });

  it.each([
    ['key_rejected', 'api_key_rejected'],
    ['out_of_credit', 'model_out_of_credit'],
    ['rate_limited', 'model_rate_limited'],
    ['refused', 'model_refused'],
    ['unavailable', 'model_unavailable'],
  ] as const)('turns a %s failure into %s without retrying', async (kind, code) => {
    const provider = scriptedProvider(new ModelFailure(kind, 'provider detail'));
    await expect(runModelTask(deps(provider), OWNER, task, { word: 'hi', times: 1 })).rejects.toMatchObject({ code });
    expect(provider.requests).toHaveLength(1);
  });

  it('never puts the API key in an error', async () => {
    const provider = scriptedProvider(new ModelFailure('key_rejected', 'rejected'));
    const error = await runModelTask(deps(provider, { apiKey: async () => 'sk-ant-secret-value' }), OWNER, task, { word: 'hi', times: 1 }).catch((e: Error) => e);
    expect(String((error as Error).message)).not.toContain('sk-ant-secret-value');
  });
});

describe('canonicalJson', () => {
  it('orders keys at every depth and keeps array order', () => {
    expect(canonicalJson({ b: 1, a: { d: [2, 1], c: null } })).toBe('{"a":{"c":null,"d":[2,1]},"b":1}');
  });
});
