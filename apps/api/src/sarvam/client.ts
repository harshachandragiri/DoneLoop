import { createHash, randomUUID } from 'node:crypto';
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
  capability: 'chat' | 'embedding' | 'document' | 'listen' | 'speak' | 'decide' | 'translate' | 'look';
  model: string;
  attempt: number;
  status: 'ok' | 'error';
  errorClass?: ErrorClass;
  inputTokens?: number;
  outputTokens?: number;
  latencyMs: number;
  costInr: number;
  /** Which request this was. The rest is for those who want to see what the model was given and what it said. */
  name?: string;
  prompt?: string;
  input?: string;
  output?: string;
}
export interface CallOptions {
  onCall?: (record: CallRecord) => void | Promise<void>;
  timeoutMs?: number;
  name?: string;
  /** The fixed part of the instructions, when some of it changes with each request. */
  prompt?: string;
}
export interface ChatOptions extends CallOptions {
  maxTokens?: number;
  /** Lets the model reason first. Slower, and reasoning counts toward maxTokens. json() then skips the enforced format, which turns reasoning off, and only its first try reasons. */
  think?: boolean;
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

const TranscriptReply = z.object({ transcript: z.string().nullish(), language_code: z.string().nullish() });
const DictateReply = z.object({ text: z.string(), language_code: z.string().nullish(), degraded: z.string().nullish() });
const SpeechReply = z.object({ audios: z.array(z.string().min(1)).min(1) });
const TranslationReply = z.object({ translated_text: z.string().trim().min(1) });
const DecisionReply = z.object({ answers: z.record(z.string(), z.object({ noul: z.number().min(0).max(1) })), usage: z.object({ input_tokens: z.number() }).nullish() });
const JobReply = z.object({ job_id: z.string(), status: z.string() });
const ParseReply = z.object({
  documents: z.array(
    z.object({
      pages: z.array(z.object({ page_num: z.number(), status: z.string().nullish(), blocks: z.array(z.object({ text: z.string().nullish(), layout_tag: z.string().nullish(), reading_order: z.number().nullish() })).nullish() })).nullish(),
    }),
  ),
});
export interface ParsedPage {
  page: number;
  blocks: { kind: string; text: string }[];
}

/** What a call is recorded with, besides its figures. */
interface Note<T> {
  name: string | undefined;
  prompt: string;
  input: string;
  output: (reply: T) => string;
}
const said = (r: z.infer<typeof ChatReply>) => r.choices[0]!.message.content ?? '';

/** With an enforced shape the model sometimes writes blank lines until its tokens run out. A line break inside words is written as \\n, so this never cuts an answer. */
const BLANKS = ['\n\n\n', '\n \n \n', '\n  \n  \n', '\n    \n    \n'];
const MAX_ATTEMPTS = 3;
const JSON_TRIES = 3;
/**
 * The JSON of a reply. The model sometimes writes its own control marks after good JSON, as in `{"tool":"records"<|tool_calls...`,
 * and leaves the last brackets out. What stands before the marks is kept and closed. The schema still decides whether it is usable.
 */
export function whole(reply: string): string {
  const mark = reply.indexOf('<|', reply.indexOf('{'));
  if (mark >= 0) return closed(reply.slice(reply.indexOf('{'), mark).replace(/[\s,]+$/, ''));
  const text = reply.slice(reply.indexOf('{')).trimEnd();
  const tries = [
    text.slice(0, text.lastIndexOf('}') + 1),
    // Stopped in the blank lines after a finished value.
    ...(/["\]}\w]\s*,?$/.test(text) ? [closed(text.replace(/[\s,]+$/, ''), false)] : []),
    // Only the closing marks at the very end are wrong, as in `...DESC"}]"}"`. Those are written again. Words are never cut.
    ...(/[\]}][\s",]*$/.test(text) ? [closed(text.replace(/[\s,"\]}]+$/, ''))] : []),
  ];
  return tries.find((t) => {
    try {
      return Boolean(JSON.parse(t));
    } catch {
      return false;
    }
  }) ?? tries[0]!;
}
/** Closes what is still open. Empty when it ends inside words and `words` is false. */
function closed(text: string, words = true): string {
  const open: string[] = [];
  let quoted = false;
  for (let i = 0; i < text.length; i++) {
    const c = text[i]!;
    if (quoted) {
      if (c === '\\') i++;
      else if (c === '"') quoted = false;
    } else if (c === '"') quoted = true;
    else if (c === '{' || c === '[') open.push(c === '{' ? '}' : ']');
    else if (c === '}' || c === ']') open.pop();
    // Everything after the first whole object is a repeat.
    if (!quoted && i && !open.length) return text.slice(0, i + 1);
  }
  if (quoted && !words) return '';
  return text + (quoted ? '"' : '') + open.reverse().join('');
}
const withRule = (messages: Message[], rule: string): Message[] =>
  messages[0]?.role === 'system' ? [{ role: 'system', content: `${messages[0].content}\n${rule}` }, ...messages.slice(1)] : [{ role: 'system', content: rule }, ...messages];

/** Rupees, from the published prices plus 18% GST, checked 2026-12-25. An estimate: the Sarvam dashboard has the real figure. */
const GST = 1.18;
export const PAGE_COST = 0.5 * GST;
const LISTEN_COST_PER_SECOND = (0.49 / 60) * GST;
const DICTATE_COST_PER_SECOND = (0.5 / 60) * GST;
const SPEAK_COST_PER_CHARACTER = (2 / 1000) * GST;
const TRANSLATE_COST_PER_CHARACTER = (2 / 1000) * GST;
function costOf(capability: CallRecord['capability'], input = 0, output = 0): number {
  return ((capability === 'chat' || capability === 'look' ? input * 10 + output * 25 : input * (capability === 'decide' ? 4 : 2)) / 1e6) * GST;
}
export const EMBEDDING_DIMENSIONS = 768;

/** The same instructions always give the same few letters. */
const version = (prompt: string) => createHash('sha256').update(prompt).digest('hex').slice(0, 7);

export class SarvamClient {
  constructor(
    private readonly config: Config,
    private readonly fetcher: typeof fetch = fetch,
    private readonly sleep: (ms: number) => Promise<void> = (ms) => new Promise((r) => setTimeout(r, ms)),
  ) {}

  get configured() {
    return Boolean(this.config.SARVAM_API_KEY);
  }

  async chat(messages: Message[], opts: ChatOptions = {}): Promise<string> {
    return this.complete(messages, undefined, opts);
  }

  /**
   * Returns schema-valid data, or fails after three tries.
   * The enforced JSON format sometimes gets stuck writing blank lines until its tokens run out. Asking again the same
   * way can get stuck again, so later tries describe the schema in words instead. The result is checked either way.
   */
  async json<T>(name: string, schema: ZodType<T>, messages: Message[], opts: ChatOptions = {}): Promise<T> {
    // What we ask for stays strict, even where reading the reply is lenient.
    const shape = z.toJSONSchema(schema, { io: 'input', override: ({ jsonSchema: j }) => void (j.type === 'object' && j.properties && Object.assign(j, { required: Object.keys(j.properties), additionalProperties: false })) });
    const enforced = { type: 'json_schema', json_schema: { name, strict: true, schema: shape } };
    const compact = 'Reply with compact JSON on one line, without line breaks or indentation.';
    let correction: Message[] = [];
    let last = new SarvamError('model', 'The model gave no answer');
    for (let i = 0; i < JSON_TRIES; i++) {
      const strict = i === 0 && !opts.think;
      const rule = strict ? compact : `${compact} Reply with nothing else. It must match the "${name}" JSON Schema:\n${JSON.stringify(shape)}`;
      let good: { data: T } | null = null;
      let text = '';
      let problem = 'The reply was not valid JSON';
      // Checked before the call is recorded, so a rejected reply shows as a failure.
      const read = (reply: string) => {
        text = reply;
        try {
          const r = schema.safeParse(JSON.parse(whole(text)));
          if (r.success) good = { data: r.data };
          else problem = r.error.issues.slice(0, 5).map((x) => `${x.path.join('.')}: ${x.message}`).join('; ');
        } catch {
          // Keep the default problem.
        }
        return good ? undefined : new SarvamError('validation', `Model output did not match ${name}: ${problem}`);
      };
      try {
        await this.complete([...withRule(messages, rule), ...correction], strict ? enforced : undefined, { ...opts, name, prompt: opts.prompt ?? messages[0]?.content, think: opts.think && i === 0 }, read);
        return (good as { data: T } | null)!.data;
      } catch (e) {
        if (!(e instanceof SarvamError) || !['model', 'validation'].includes(e.errorClass)) throw e;
        last = e;
        correction = e.errorClass === 'model' ? [] : [{ role: 'assistant', content: text }, { role: 'user', content: `That reply was rejected. ${problem}. Reply again with corrected JSON only.` }];
      }
    }
    throw last;
  }

  /** Describes one picture. A separate model, because the main one reads text only. */
  async look(ask: string, image: string, opts: ChatOptions = {}): Promise<string> {
    const model = this.config.SARVAM_IMAGE_MODEL;
    const body = { model, max_tokens: opts.maxTokens ?? 300, messages: [{ role: 'user', content: [{ type: 'text', text: ask }, { type: 'image_url', image_url: { url: image } }] }] };
    const reply = await this.post('look', model, '/v2/chat/completions', body, ChatReply, opts, (r) => (r.choices[0]!.message.content?.trim() ? undefined : new SarvamError('model', 'The model returned an empty reply')), { name: opts.name, prompt: version(opts.prompt ?? ask), input: ask, output: said });
    return reply.choices[0]!.message.content!.trim();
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

  /** Submits one document of up to 20 pages, waits for it, and returns its text page by page. */
  async parseDocument(file: { content: Buffer; mime: string; pages: number }, language: string, opts: CallOptions = {}): Promise<ParsedPage[]> {
    const model = 'sarvam-vision-v1';
    const pdf = file.mime === 'application/pdf';
    const ext = pdf ? 'pdf' : file.mime === 'image/png' ? 'png' : 'jpg';
    // One key for every attempt, so a retry cannot create and charge for a second job.
    const key = randomUUID();
    const job = await this.attempt('document', model, JobReply, opts, () => {
      const form = new FormData();
      // The real file name stays with us. It can contain personal details.
      form.append('file', new Blob([new Uint8Array(file.content)], { type: file.mime }), `document.${ext}`);
      form.append('language', language);
      form.append('output_format', 'md');
      if (pdf) form.append('digital_text', 'true');
      return ['/doc-ai/v1/job/parse', { method: 'POST', headers: { 'idempotency-key': key }, body: form }];
    }, { cost: file.pages * PAGE_COST });
    const quiet = { timeoutMs: 20_000 };
    const deadline = Date.now() + 180_000;
    let status = job.status;
    while (!['completed', 'partially_completed', 'failed', 'rejected'].includes(status)) {
      if (Date.now() > deadline) throw new SarvamError('transient', 'Reading the document took too long');
      await this.sleep(1000);
      status = (await this.attempt('document', model, JobReply, quiet, () => [`/doc-ai/v1/job/${encodeURIComponent(job.job_id)}/status`, {}])).status;
    }
    if (status === 'failed' || status === 'rejected') throw new SarvamError('permanent', 'Sarvam could not read this document');
    const reply = await this.attempt('document', model, ParseReply, quiet, () => [`/doc-ai/v1/job/${encodeURIComponent(job.job_id)}/results`, {}]);
    return (reply.documents[0]?.pages ?? []).map((p) => ({
      page: p.page_num,
      blocks: [...(p.blocks ?? [])].sort((a, b) => (a.reading_order ?? 0) - (b.reading_order ?? 0)).map((b) => ({ kind: b.layout_tag ?? 'paragraph', text: b.text ?? '' })),
    }));
  }

  /** Up to 30 seconds of speech, in any of the supported languages or a mix. */
  async transcribe(wav: Buffer, seconds: number, terms: string[], opts: CallOptions = {}): Promise<{ text: string; language: string | null }> {
    const model = this.config.SARVAM_STT_MODEL;
    const reply = await this.attempt('listen', model, TranscriptReply, opts, () => {
      const form = new FormData();
      form.append('file', new Blob([new Uint8Array(wav)], { type: 'audio/wav' }), 'speech.wav');
      form.append('model', model);
      form.append('language_code', 'unknown');
      // Keeps English terms in English letters inside an Indian language.
      form.append('mode', 'codemix');
      if (terms.length) form.append('keyterms', JSON.stringify(terms.slice(0, 50).map((t) => t.slice(0, 64))));
      return ['/speech-to-text', { method: 'POST', body: form }];
    }, { cost: seconds * LISTEN_COST_PER_SECOND });
    return { text: reply.transcript?.trim() ?? '', language: reply.language_code ?? null };
  }

  /** Up to 30 seconds of speech as clean written text: without fillers, and with spoken corrections applied. */
  async dictate(wav: Buffer, seconds: number, terms: string[], opts: CallOptions = {}): Promise<{ text: string; language: string | null }> {
    // The dated model is chosen by Sarvam. This name is for our own records.
    const reply = await this.attempt('listen', this.config.SARVAM_DICTATE_MODEL, DictateReply, opts, () => {
      const form = new FormData();
      form.append('file', new Blob([new Uint8Array(wav)], { type: 'audio/wav' }), 'note.wav');
      form.append('language_code', 'auto');
      form.append('mode', 'codemix');
      form.append('style', JSON.stringify({ preset: 'clean' }));
      if (terms.length) form.append('vocabulary', JSON.stringify([...new Set(terms.slice(0, 50).map((t) => t.slice(0, 64)))].map((word) => ({ word }))));
      return ['/v2/dictate', { method: 'POST', body: form }];
    }, { cost: seconds * DICTATE_COST_PER_SECOND });
    return { text: reply.text.trim(), language: reply.language_code ?? null };
  }

  /** Returns MP3 audio as base64. */
  async speak(text: string, language: string, opts: CallOptions = {}): Promise<string> {
    const model = this.config.SARVAM_TTS_MODEL;
    const speaker = this.config.SARVAM_TTS_SPEAKER;
    const body = { text, model, language_code: language, output_audio_codec: 'mp3', ...(speaker && { speaker }) };
    const reply = await this.attempt('speak', model, SpeechReply, opts, () => ['/text-to-speech', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) }], { cost: text.length * SPEAK_COST_PER_CHARACTER });
    return reply.audios[0]!;
  }

  /** Yes or no questions about one text. Returns how likely "yes" is for each, from 0 to 1, in the same order. */
  async decide(state: object, questions: { ask: string; yes: string; no: string }[], opts: CallOptions = {}): Promise<number[]> {
    const model = this.config.SARVAM_DECISION_MODEL;
    const body = { model, state, questions: Object.fromEntries(questions.map((q, i) => [`q${i + 1}`, { type: 'noul', instructions: q.ask, criteria: { true: q.yes, false: q.no } }])) };
    const reply = await this.post('decide', model, '/v2/systemone', body, DecisionReply, opts, (r) => (questions.every((_, i) => r.answers[`q${i + 1}`]) ? undefined : new SarvamError('model', 'Not every question was answered')));
    return questions.map((_, i) => reply.answers[`q${i + 1}`]!.noul);
  }

  /** At most 1,000 characters. Everyday style, which leaves technical terms in English as people say them. */
  async translate(text: string, language: string, opts: CallOptions = {}): Promise<string> {
    const model = this.config.SARVAM_TRANSLATE_MODEL;
    const body = { model, input: text, source_language_code: 'auto', target_language_code: language, mode: 'modern-colloquial' };
    const reply = await this.attempt('translate', model, TranslationReply, opts, () => ['/translate', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) }], { cost: text.length * TRANSLATE_COST_PER_CHARACTER });
    return reply.translated_text;
  }

  private async complete(messages: Message[], format: object | undefined, opts: ChatOptions, check?: (text: string) => SarvamError | undefined): Promise<string> {
    const model = this.config.SARVAM_CHAT_MODEL;
    const body = { model, messages, max_tokens: opts.maxTokens ?? 2000, reasoning_effort: opts.think ? 'low' : 'none', ...(format && { response_format: format, stop: BLANKS }) };
    // Judged before the call is recorded, so a useless reply shows as a failure and not as a success.
    const reply = await this.post('chat', model, '/v2/chat/completions', body, ChatReply, opts, (r) => {
      const choice = r.choices[0]!;
      if (choice.finish_reason === 'length') return new SarvamError('model', 'The model ran out of output tokens');
      if (!choice.message.content?.trim()) return new SarvamError('model', 'The model returned an empty reply');
      return check?.(choice.message.content);
    }, { name: opts.name, prompt: version(opts.prompt ?? messages[0]!.content), input: messages.at(-1)!.content, output: said });
    return reply.choices[0]!.message.content!;
  }

  private post<T>(capability: CallRecord['capability'], model: string, path: string, body: object, schema: ZodType<T>, opts: CallOptions, judge?: (reply: T) => SarvamError | undefined, note?: Note<T>): Promise<T> {
    return this.attempt(capability, model, schema, opts, () => [path, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) }], { judge, note });
  }

  private async attempt<T>(capability: CallRecord['capability'], model: string, schema: ZodType<T>, opts: CallOptions, request: () => [string, RequestInit], { judge, cost, note }: { judge?: (reply: T) => SarvamError | undefined; note?: Note<T>; /** Rupees, for calls not priced by tokens. */ cost?: number } = {}): Promise<T> {
    if (!this.config.SARVAM_API_KEY) throw new SarvamError('permission', 'SARVAM_API_KEY is not set');
    const limit = opts.timeoutMs ?? 40_000;
    const begun = performance.now();
    for (let attempt = 1; ; attempt++) {
      const started = performance.now();
      const record = (r: Partial<CallRecord> & Pick<CallRecord, 'status'>) =>
        opts.onCall?.({ capability, model, attempt, latencyMs: Math.round(performance.now() - started), costInr: 0, name: note?.name, prompt: note?.prompt, input: note?.input, ...r });
      let reply: T;
      try {
        const [path, init] = request();
        reply = await this.once(path, init, schema, limit);
      } catch (e) {
        const err = e instanceof SarvamError ? e : new SarvamError('transient', 'Could not reach Sarvam');
        await record({ status: 'error', errorClass: err.errorClass });
        // A learner is waiting: once the time limit is used up, stop instead of starting over.
        if (err.errorClass !== 'transient' || attempt >= MAX_ATTEMPTS || performance.now() - begun >= limit) throw err;
        const wait = Math.min(err.retryAfterMs ?? Math.random() * 1000 * 2 ** attempt, 20_000);
        // Told to wait longer than anyone will: say so now, not after the wait.
        if (err.retryAfterMs && performance.now() - begun + err.retryAfterMs >= limit) throw err;
        await this.sleep(wait);
        continue;
      }
      // Outside the try: a failure to save the record must not repeat a paid call.
      const usage = (reply as { usage?: { prompt_tokens?: number; input_tokens?: number; completion_tokens?: number } | null }).usage;
      const input = usage?.prompt_tokens ?? usage?.input_tokens;
      const bad = judge?.(reply);
      await record({
        status: bad ? 'error' : 'ok',
        output: note?.output(reply),
        errorClass: bad?.errorClass,
        inputTokens: input,
        outputTokens: usage?.completion_tokens,
        costInr: cost ?? (['chat', 'embedding', 'decide', 'look'].includes(capability) ? costOf(capability, input, usage?.completion_tokens) : 0),
      });
      if (bad) throw bad;
      return reply;
    }
  }

  private async once<T>(path: string, init: RequestInit, schema: ZodType<T>, timeoutMs: number): Promise<T> {
    const res = await this.fetcher(this.config.SARVAM_BASE_URL + path, {
      ...init,
      headers: { ...init.headers, 'api-subscription-key': this.config.SARVAM_API_KEY! },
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
