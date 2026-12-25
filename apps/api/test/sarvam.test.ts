import { describe, expect, it } from 'vitest';
import { z } from 'zod';
import { loadConfig } from '../src/config.ts';
import { STUCK } from './simulator.ts';
import { classify, SarvamClient, type CallRecord } from '../src/sarvam/client.ts';

const config = { ...loadConfig(), SARVAM_API_KEY: 'test-key' };
const reply = (status: number, body: unknown, headers = {}) => new Response(JSON.stringify(body), { status, headers });
const chat = (content: string, finish_reason = 'stop') => reply(200, { choices: [{ finish_reason, message: { content } }], usage: { prompt_tokens: 5, completion_tokens: 2 } });

function setup(...replies: (Response | Error)[]) {
  const sent: { url: string; init: RequestInit }[] = [];
  const waits: number[] = [];
  const client = new SarvamClient(
    config,
    (async (url: string, init: RequestInit) => {
      sent.push({ url, init });
      const r = replies[sent.length - 1];
      if (!r) throw new Error('Unexpected extra call');
      if (r instanceof Error) throw r;
      return r;
    }) as typeof fetch,
    async (ms) => void waits.push(ms),
  );
  return { client, sent, waits };
}
const ask = [{ role: 'user' as const, content: 'hi' }];

describe('failure classification', () => {
  it.each([
    [429, 'rate_limit_exceeded_error', 'transient'],
    [429, 'seat_budget_exhausted_error', 'permanent'],
    [503, 'model_overloaded', 'transient'],
    [402, 'insufficient_quota_error', 'permanent'],
    [403, 'invalid_api_key_error', 'permission'],
    [401, '', 'permission'],
    [400, '', 'permanent'],
  ])('%i %s is %s', (status, code, expected) => expect(classify(status, code)).toBe(expected));
});

describe('SarvamClient', () => {
  it('sends a note to Dictate in the shape the service accepts', async () => {
    const { client, sent } = setup(reply(200, { text: ' A clean note. ', transcript: 'um, a clean note', language_code: 'en-IN', degraded: null }));
    expect(await client.dictate(Buffer.alloc(44), 2, ['LEFT JOIN', 'LEFT JOIN'])).toEqual({ text: 'A clean note.', language: 'en-IN' });
    const form = sent[0]!.init.body as FormData;
    expect(sent[0]!.url).toMatch(/\/v2\/dictate$/);
    expect([form.get('language_code'), form.get('vocabulary'), form.get('style')]).toEqual(['auto', '[{"word":"LEFT JOIN"}]', '{"preset":"clean"}']);
  });
  it('retries transient failures, honours Retry-After and records every attempt', async () => {
    const { client, waits } = setup(reply(503, {}, { 'retry-after': '3' }), new TypeError('network'), chat('ready'));
    const calls: CallRecord[] = [];
    expect(await client.chat(ask, { onCall: (r) => void calls.push(r) })).toBe('ready');
    expect(waits[0]).toBe(3000);
    expect(calls.map((c) => [c.attempt, c.status])).toEqual([[1, 'error'], [2, 'error'], [3, 'ok']]);
    expect(calls[2]).toMatchObject({ inputTokens: 5, outputTokens: 2 });
  });

  it('gives up after three attempts', async () => {
    const { client, sent } = setup(reply(500, {}), reply(500, {}), reply(500, {}));
    await expect(client.chat(ask)).rejects.toMatchObject({ errorClass: 'transient' });
    expect(sent).toHaveLength(3);
  });

  it('does not retry a rejected key, and never puts the key in the error', async () => {
    const { client, sent } = setup(reply(403, { error: { code: 'invalid_api_key_error' } }));
    const err = await client.chat(ask).catch((e: Error) => e);
    expect(err).toMatchObject({ errorClass: 'permission' });
    expect(String(err)).not.toContain('test-key');
    expect(sent).toHaveLength(1);
  });

  it('repairs invalid structured output once', async () => {
    const { client, sent } = setup(chat('{"n":"x"}'), chat('{"n":4}'));
    expect(await client.json('number', z.object({ n: z.number() }), ask)).toEqual({ n: 4 });
    expect(String(sent[1]!.init.body)).toContain('rejected');
  });

  it('fails after three tries instead of looping', async () => {
    const { client, sent } = setup(chat('nope'), chat('nope'), chat('nope'));
    await expect(client.json('number', z.object({ n: z.number() }), ask)).rejects.toMatchObject({ errorClass: 'validation' });
    expect(sent).toHaveLength(3);
  });

  it('asks a different way after a stuck reply, without sending the blank lines back', async () => {
    const { client, sent } = setup(chat(STUCK, 'length'), chat('```json\n{"n":4}\n```'));
    expect(await client.json('number', z.object({ n: z.number() }), ask)).toEqual({ n: 4 });
    const second = JSON.parse(String(sent[1]!.init.body)) as { response_format?: unknown; messages: unknown[] };
    expect(second.response_format).toBeUndefined();
    expect(second.messages).toHaveLength(2);
    expect(JSON.stringify(second.messages)).toContain('"number\\\" JSON Schema');
  });

  it('reasons on the first try only, so running out of room cannot repeat', async () => {
    const { client, sent } = setup(chat('', 'length'), chat('{"n":4}'));
    expect(await client.json('number', z.object({ n: z.number() }), ask, { think: true })).toEqual({ n: 4 });
    const bodies = sent.map((s) => JSON.parse(String(s.init.body)) as { reasoning_effort: string; response_format?: unknown });
    expect(bodies.map((b) => [b.reasoning_effort, b.response_format])).toEqual([['low', undefined], ['none', undefined]]);
  });

  it('does not start over once the time limit has passed', async () => {
    const client = new SarvamClient(config, (async () => {
      await new Promise((r) => setTimeout(r, 30));
      throw new DOMException('late', 'TimeoutError');
    }) as unknown as typeof fetch, async () => {});
    const calls: CallRecord[] = [];
    await expect(client.chat(ask, { timeoutMs: 20, onCall: (r) => void calls.push(r) })).rejects.toMatchObject({ errorClass: 'transient' });
    expect(calls).toHaveLength(1);
  });

  it('treats cut-off output as a failure', async () => {
    await expect(setup(chat('half a sen', 'length')).client.chat(ask)).rejects.toMatchObject({ errorClass: 'model' });
  });

  it('adds the right embedding prefix, keeps order and rejects wrong sizes', async () => {
    const v = (x: number) => Array<number>(768).fill(x);
    const { client, sent } = setup(reply(200, { data: [{ index: 1, embedding: v(2) }, { index: 0, embedding: v(1) }] }), reply(200, { data: [{ index: 0, embedding: [1] }] }));
    expect((await client.embed('passage', ['a', 'b'])).map((e) => e[0])).toEqual([1, 2]);
    expect(String(sent[0]!.init.body)).toContain('title: none | text: a');
    await expect(client.embed('query', ['a'])).rejects.toMatchObject({ errorClass: 'model' });
  });
});
