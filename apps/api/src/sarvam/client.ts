import { z, type ZodType } from 'zod';
import type { Config } from '../config.ts';

export type ErrorClass = 'transient' | 'permanent' | 'permission' | 'validation' | 'model';

export class SarvamError extends Error {
  constructor(
    readonly errorClass: ErrorClass,
    message: string,
    readonly status?: number,
    readonly retryAfterMs?: number,
  ) {
    super(message);
  }
}

export interface CallRecord {
  capability: 'chat' | 'embedding';
  model: string;
  attempt: number;
  status: 'ok' | 'error';
  errorClass?: ErrorClass;
  inputTokens?: number;
  outputTokens?: number;
  latencyMs: number;
}
export interface CallOptions {
  onCall?: (record: CallRecord) => void | Promise<void>;
  timeoutMs?: number;
}
export interface Message {
  role: 'system' | 'user' | 'assistant';
  content: string;
}

/** Maps an HTTP failure to one retry decision. See docs/SARVAM_INTEGRATION.md section 7. */
export function classify(status: number, code: string): ErrorClass {
  if (code === 'seat_budget_exhausted_error') return 'permanent';
  if (status === 401 || status === 403) return 'permission';
  if (status === 408 || status === 429 || status >= 500) return 'transient';
  return 'permanent';
}

const ChatReply = z.object({
  choices: z.array(z.object({ finish_reason: z.string().nullish(), message: z.object({ content: z.string().nullish() }) })).min(1),
  usage: z.object({ prompt_tokens: z.number(), completion_tokens: z.number() }).nullish(),
});
const EmbeddingReply = z.object({
  data: z.array(z.object({ index: z.number(), embedding: z.array(z.number()) })),
  usage: z.object({ prompt_tokens: z.number() }).nullish(),
});

const MAX_ATTEMPTS = 3;
export const EMBEDDING_DIMENSIONS = 768;

export class SarvamClient {
  constructor(
    private readonly config: Config,
    private readonly fetcher: typeof fetch = fetch,
    private readonly sleep: (ms: number) => Promise<void> = (ms) => new Promise((r) => setTimeout(r, ms)),
  ) {}

  get configured() {
    return Boolean(this.config.SARVAM_API_KEY);
  }

  async chat(messages: Message[], opts: CallOptions & { maxTokens?: number } = {}): Promise<string> {
    return this.complete(messages, undefined, opts);
  }

  /** Returns schema-valid data. One repair attempt is made, showing the model what was wrong. */
  async json<T>(name: string, schema: ZodType<T>, messages: Message[], opts: CallOptions & { maxTokens?: number } = {}): Promise<T> {
    const format = { type: 'json_schema', json_schema: { name, strict: true, schema: z.toJSONSchema(schema) } };
    let convo = messages;
    let problem = '';
    for (let i = 0; i < 2; i++) {
      const text = await this.complete(convo, format, opts);
      try {
        const r = schema.safeParse(JSON.parse(text));
        if (r.success) return r.data;
        problem = r.error.issues.slice(0, 5).map((x) => `${x.path.join('.')}: ${x.message}`).join('; ');
      } catch {
        problem = 'The reply was not valid JSON';
      }
      convo = [...messages, { role: 'assistant', content: text }, { role: 'user', content: `That reply was rejected. ${problem}. Reply again with corrected JSON only.` }];
    }
    throw new SarvamError('validation', `Model output did not match ${name}: ${problem}`);
  }

  async embed(kind: 'query' | 'passage', texts: string[], opts: CallOptions = {}): Promise<number[][]> {
    // These prefixes are required by the model; mixing them up silently lowers quality.
    const prefix = kind === 'query' ? 'task: search result | query: ' : 'title: none | text: ';
    const model = this.config.SARVAM_EMBEDDING_MODEL;
    const reply = await this.post('embedding', model, '/v2/embeddings', { model, input: texts.map((t) => prefix + t) }, EmbeddingReply, opts);
    const vectors = [...reply.data].sort((a, b) => a.index - b.index).map((d) => d.embedding);
    if (vectors.length !== texts.length || vectors.some((v) => v.length !== EMBEDDING_DIMENSIONS)) {
      throw new SarvamError('model', 'Embedding reply had an unexpected shape');
    }
    return vectors;
  }

  private async complete(messages: Message[], format: object | undefined, opts: CallOptions & { maxTokens?: number }): Promise<string> {
    const model = this.config.SARVAM_CHAT_MODEL;
    const max_tokens = Math.min(opts.maxTokens ?? this.config.SARVAM_MAX_OUTPUT_TOKENS, this.config.SARVAM_MAX_OUTPUT_TOKENS);
    const reply = await this.post('chat', model, '/v2/chat/completions', { model, messages, max_tokens, reasoning_effort: 'low', ...(format && { response_format: format }) }, ChatReply, opts);
    const choice = reply.choices[0]!;
    if (choice.finish_reason === 'length') throw new SarvamError('model', 'The model ran out of output tokens');
    if (!choice.message.content) throw new SarvamError('model', 'The model returned an empty reply');
    return choice.message.content;
  }

  private async post<T>(capability: CallRecord['capability'], model: string, path: string, body: object, schema: ZodType<T>, opts: CallOptions): Promise<T> {
    if (!this.config.SARVAM_API_KEY) throw new SarvamError('permission', 'SARVAM_API_KEY is not set');
    for (let attempt = 1; ; attempt++) {
      const started = performance.now();
      const record = (r: Partial<CallRecord> & Pick<CallRecord, 'status'>) =>
        opts.onCall?.({ capability, model, attempt, latencyMs: Math.round(performance.now() - started), ...r });
      try {
        const reply = await this.once(path, body, schema, opts.timeoutMs ?? 60_000);
        const usage = (reply as { usage?: { prompt_tokens?: number; completion_tokens?: number } | null }).usage;
        await record({ status: 'ok', inputTokens: usage?.prompt_tokens, outputTokens: usage?.completion_tokens });
        return reply;
      } catch (e) {
        const err = e instanceof SarvamError ? e : new SarvamError('transient', 'Could not reach Sarvam');
        await record({ status: 'error', errorClass: err.errorClass });
        if (err.errorClass !== 'transient' || attempt >= MAX_ATTEMPTS) throw err;
        await this.sleep(Math.min(err.retryAfterMs ?? Math.random() * 1000 * 2 ** attempt, 20_000));
      }
    }
  }

  private async once<T>(path: string, body: object, schema: ZodType<T>, timeoutMs: number): Promise<T> {
    const res = await this.fetcher(this.config.SARVAM_BASE_URL + path, {
      method: 'POST',
      headers: { 'content-type': 'application/json', 'api-subscription-key': this.config.SARVAM_API_KEY! },
      body: JSON.stringify(body),
      signal: AbortSignal.timeout(timeoutMs),
    });
    const data: unknown = await res.json().catch(() => null);
    if (!res.ok) {
      const code = String((data as { error?: { code?: string } } | null)?.error?.code ?? '');
      const wait = Number(res.headers.get('retry-after'));
      throw new SarvamError(classify(res.status, code), `Sarvam returned ${res.status}${code ? ` (${code})` : ''}`, res.status, wait > 0 ? wait * 1000 : undefined);
    }
    const parsed = schema.safeParse(data);
    if (!parsed.success) throw new SarvamError('model', 'Sarvam returned an unexpected response shape');
    return parsed.data;
  }
}
