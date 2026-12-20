import Anthropic from '@anthropic-ai/sdk';
import { zodOutputFormat } from '@anthropic-ai/sdk/helpers/zod';
import { z } from 'zod';

import type { LlmClient, LlmResult } from './types';

const OutputSchema = z.object({
  script: z.string(),
  alternatives: z.array(z.string()),
});
const OUTPUT_FORMAT = zodOutputFormat(OutputSchema);

export interface LlmUsage {
  inputTokens: number;
  outputTokens: number;
}

export class LlmError extends Error {
  constructor(
    readonly kind: 'rate_limited' | 'overloaded' | 'refused' | 'bad_output' | 'aborted' | 'upstream',
    message?: string,
    /** Tokens billed for the failed call, when the provider reported them. */
    readonly usage?: LlmUsage,
  ) {
    super(message ?? kind);
  }
}

/** Claude-backed implementation. Model is configuration so it can change without a deploy. */
export class AnthropicLlm implements LlmClient {
  private readonly client: Anthropic;

  constructor(
    apiKey: string,
    private readonly model: string,
  ) {
    // No SDK retries: a retried call can be billed twice and outlast the app's 45 s timeout.
    this.client = new Anthropic({ apiKey, maxRetries: 0, timeout: 40_000 });
  }

  async complete(system: string, user: string, _wantsAlternatives: boolean, maxTokens: number, signal?: AbortSignal): Promise<LlmResult> {
    let response: Anthropic.Message;
    try {
      // `create`, not `parse`: `parse` throws a plain error on a cut-off or refused reply, which
      // would lose the stop reason and the billed usage.
      response = await this.client.messages.create(
        {
          model: this.model,
          max_tokens: maxTokens,
          system,
          messages: [{ role: 'user', content: user }],
          output_config: { effort: 'low', format: OUTPUT_FORMAT },
        },
        { signal },
      );
    } catch (e) {
      throw mapError(e);
    }
    // Refused, cut-off and unusable completions are still billed: report their usage.
    const usage: LlmUsage = { inputTokens: response.usage.input_tokens, outputTokens: response.usage.output_tokens };
    if (response.stop_reason === 'refusal') throw new LlmError('refused', undefined, usage);
    if (response.stop_reason === 'max_tokens') throw new LlmError('bad_output', 'max_tokens', usage);
    const text = response.content.find((b): b is Anthropic.TextBlock => b.type === 'text')?.text;
    let out: z.infer<typeof OutputSchema> | null = null;
    try {
      out = text === undefined ? null : OUTPUT_FORMAT.parse(text);
    } catch {
      out = null;
    }
    if (!out || !out.script.trim()) throw new LlmError('bad_output', undefined, usage);
    return {
      text: out.script.trim(),
      alternatives: out.alternatives.map((a) => a.trim()).filter(Boolean).slice(0, 3),
      ...usage,
    };
  }
}

function mapError(e: unknown): LlmError {
  if (e instanceof LlmError) return e;
  if (e instanceof Anthropic.APIUserAbortError) return new LlmError('aborted');
  if (e instanceof Anthropic.RateLimitError) return new LlmError('rate_limited');
  if (e instanceof Anthropic.InternalServerError) return new LlmError('overloaded');
  if (e instanceof Anthropic.APIConnectionError) return new LlmError('upstream', 'connection');
  if (e instanceof Anthropic.APIError) return new LlmError('upstream', `status ${e.status}`);
  return new LlmError('upstream');
}
