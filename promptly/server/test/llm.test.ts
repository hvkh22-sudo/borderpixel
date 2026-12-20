import Anthropic from '@anthropic-ai/sdk';
import { describe, expect, it } from 'vitest';

import { AnthropicLlm, LlmError } from '../src/llm';

function llmReturning(create: () => Promise<unknown>) {
  const llm = new AnthropicLlm('test-key', 'model');
  (llm as unknown as { client: unknown }).client = { messages: { create } };
  return llm;
}

/** A reply whose single text block holds `json` (an object is serialised). */
function reply(stop_reason: string, json: unknown) {
  const text = typeof json === 'string' ? json : JSON.stringify(json);
  return { stop_reason, usage, content: json === null ? [] : [{ type: 'text', text }] };
}

const usage = { input_tokens: 900, output_tokens: 40 };

describe('AnthropicLlm', () => {
  it('carries the billed usage on a refusal', async () => {
    const llm = llmReturning(async () => reply('refusal', null));
    const err = await llm.complete('s', 'u', false, 1000).catch((e: unknown) => e);
    expect(err).toBeInstanceOf(LlmError);
    expect(err).toMatchObject({ kind: 'refused', usage: { inputTokens: 900, outputTokens: 40 } });
  });

  it('carries the billed usage on unusable output', async () => {
    const llm = llmReturning(async () => reply('end_turn', { script: '  ', alternatives: [] }));
    await expect(llm.complete('s', 'u', false, 1000)).rejects.toMatchObject({ kind: 'bad_output', usage: { inputTokens: 900, outputTokens: 40 } });
  });

  it('maps a client abort to an aborted error without usage', async () => {
    const llm = llmReturning(async () => {
      throw new Anthropic.APIUserAbortError();
    });
    await expect(llm.complete('s', 'u', false, 1000)).rejects.toMatchObject({ kind: 'aborted', usage: undefined });
  });

  it('returns the trimmed script, at most three non-empty alternatives and the usage, and sends the request as configured', async () => {
    let sent: { body: Record<string, unknown>; opts: { signal?: AbortSignal } } | undefined;
    const llm = new AnthropicLlm('test-key', 'the-model');
    (llm as unknown as { client: unknown }).client = {
      messages: {
        create: async (body: Record<string, unknown>, opts: { signal?: AbortSignal }) => {
          sent = { body, opts };
          return reply('end_turn', { script: '  Hook. Body.  ', alternatives: [' A ', '', 'B', '  ', 'C', 'D'] });
        },
      },
    };
    const signal = new AbortController().signal;
    await expect(llm.complete('sys', 'usr', true, 1234, signal)).resolves.toEqual({
      text: 'Hook. Body.',
      alternatives: ['A', 'B', 'C'],
      inputTokens: 900,
      outputTokens: 40,
    });
    expect(sent?.body).toMatchObject({
      model: 'the-model',
      max_tokens: 1234,
      system: 'sys',
      messages: [{ role: 'user', content: 'usr' }],
      output_config: { effort: 'low', format: { type: 'json_schema' } },
    });
    expect(sent?.opts.signal).toBe(signal);
  });

  it('treats a reply with no text block as unusable, with usage', async () => {
    const llm = llmReturning(async () => reply('end_turn', null));
    await expect(llm.complete('s', 'u', false, 1000)).rejects.toMatchObject({ kind: 'bad_output', usage: { inputTokens: 900, outputTokens: 40 } });
  });

  it('maps a reply cut off at max_tokens to bad_output with the billed usage, not upstream', async () => {
    const llm = llmReturning(async () => reply('max_tokens', '{"script": "Hook. Bo'));
    await expect(llm.complete('s', 'u', false, 1000)).rejects.toMatchObject({
      kind: 'bad_output',
      message: 'max_tokens',
      usage: { inputTokens: 900, outputTokens: 40 },
    });
  });

  it('maps a refusal that carries partial text to refused, with usage', async () => {
    const llm = llmReturning(async () => reply('refusal', '{"scr'));
    await expect(llm.complete('s', 'u', false, 1000)).rejects.toMatchObject({ kind: 'refused', usage: { inputTokens: 900, outputTokens: 40 } });
  });

  it.each([
    ['invalid JSON', 'not json'],
    ['JSON that misses the schema', '{"script": 3}'],
  ])('maps %s to bad_output with the billed usage', async (_name, text) => {
    const llm = llmReturning(async () => reply('end_turn', text));
    await expect(llm.complete('s', 'u', false, 1000)).rejects.toMatchObject({ kind: 'bad_output', usage: { inputTokens: 900, outputTokens: 40 } });
  });

  it.each([
    ['rate limit (429)', () => Anthropic.APIError.generate(429, undefined, 'slow down', new Headers()), 'rate_limited', 'rate_limited'],
    ['server error (500)', () => Anthropic.APIError.generate(500, undefined, 'boom', new Headers()), 'overloaded', 'overloaded'],
    ['connection error', () => new Anthropic.APIConnectionError({ message: 'reset' }), 'upstream', 'connection'],
    ['other API error (400)', () => Anthropic.APIError.generate(400, undefined, 'bad', new Headers()), 'upstream', 'status 400'],
    ['non-SDK error', () => new TypeError('x is undefined'), 'upstream', 'upstream'],
  ])('maps a %s to a %s error, without usage', async (_name, make, kind, message) => {
    const llm = llmReturning(async () => {
      throw make();
    });
    const err = await llm.complete('s', 'u', false, 1000).catch((e: unknown) => e);
    expect(err).toBeInstanceOf(LlmError);
    expect(err).toMatchObject({ kind, message, usage: undefined });
  });
});
