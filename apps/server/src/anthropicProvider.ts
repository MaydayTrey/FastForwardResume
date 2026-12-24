import Anthropic from '@anthropic-ai/sdk';
import { zodOutputFormat } from '@anthropic-ai/sdk/helpers/zod';
import { ModelFailure } from '@ffr/core';
import type { ModelProvider } from '@ffr/core';

/**
 * Calls the Claude API. One stateless request per call, with the answer
 * constrained to the task's schema (structured outputs).
 *
 * If the model declines a request on policy grounds, the API re-runs it on a
 * fallback model inside the same call ("fallbacks: default").
 */
export function createAnthropicProvider(): ModelProvider {
  return {
    async complete(request) {
      // A client per call: the key belongs to the request, and is never logged.
      const client = new Anthropic({ apiKey: request.apiKey });
      try {
        const message = await client.beta.messages.parse({
          model: request.model,
          max_tokens: request.maxTokens,
          betas: ['server-side-fallback-2026-07-01'],
          fallbacks: 'default',
          system: request.system,
          messages: [{ role: 'user', content: request.prompt }],
          output_config: { effort: request.effort, format: zodOutputFormat(request.schema) },
        });
        if (message.stop_reason === 'refusal') throw new ModelFailure('refused', 'The model declined the request.');
        if (message.stop_reason !== 'end_turn' || message.parsed_output === null) {
          throw new ModelFailure('invalid_output', `No usable output (${message.stop_reason}).`);
        }
        return {
          output: message.parsed_output,
          model: message.model,
          inputTokens: message.usage.input_tokens,
          outputTokens: message.usage.output_tokens,
        };
      } catch (err) {
        if (err instanceof ModelFailure) throw err;
        if (err instanceof Anthropic.AuthenticationError || err instanceof Anthropic.PermissionDeniedError) {
          throw new ModelFailure('key_rejected', 'The provider rejected the API key.');
        }
        if (err instanceof Anthropic.RateLimitError) throw new ModelFailure('rate_limited', 'Rate limited.');
        if (err instanceof Anthropic.BadRequestError) {
          // The only expected 400 from a fixed, tested request is a billing one.
          const billing = /credit balance|billing/i.test(err.message);
          console.error(`Model request rejected (400): ${err.message}`);
          throw new ModelFailure(billing ? 'out_of_credit' : 'unavailable', 'The provider rejected the request.');
        }
        if (err instanceof Anthropic.APIError) {
          console.error(`Model request failed (${err.status ?? 'no status'}): ${err.message}`);
          throw new ModelFailure('unavailable', 'The provider could not complete the request.');
        }
        // parse() throws a plain error when the reply is cut off or is not valid JSON.
        throw new ModelFailure('invalid_output', 'The reply could not be parsed.');
      }
    },
  };
}
