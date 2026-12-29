import type { INestApplication } from '@nestjs/common';
import type { Answer, AssistantReply, DocumentInfo, Goal } from '@doneloop/shared';
import { eq, sql } from 'drizzle-orm';
import { PDFDocument } from 'pdf-lib';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { createApp } from '../src/app.ts';
import { loadConfig } from '../src/config.ts';
import { DB, type Db } from '../src/db/db.ts';
import { chunks, documents, studySessions } from '../src/db/schema.ts';
import { DocumentService } from '../src/documents/documents.ts';
import { dailyTime } from '../src/assistant/understand.ts';
import { account } from './account.ts';
import { SENTENCE, simulator } from './simulator.ts';

const config = { ...loadConfig(), SARVAM_API_KEY: 'test-key' };
const sim = simulator();

let app: INestApplication;
let base: string;
beforeAll(async () => {
  app = await createApp(config, sim.fetch);
  await app.listen(0, '127.0.0.1');
  base = `${await app.getUrl()}/api/v1`;
});
afterAll(() => app.close());
beforeEach(() => {
  Object.assign(sim, { embeddingsDown: false, thinkingFails: false, chatDown: false, hasty: false, stuck: 0, intent: null });
  sim.answer = { evidence: [], answerable: true, sentences: [{ text: 'It protects sentences.', source: 1, quote: SENTENCE }] };
});

async function learner() {
  const { cookie } = await account(base, config.WEB_ORIGIN);
  return async <T>(method: string, path: string, body?: unknown): Promise<{ status: number; body: T }> => {
    const form = body instanceof FormData;
    const res = await fetch(base + path, { method, headers: { cookie, origin: config.WEB_ORIGIN, ...(body && !form ? { 'content-type': 'application/json' } : {}) }, body: form ? body : body ? JSON.stringify(body) : undefined });
    return { status: res.status, body: (await res.json()) as T };
  };
}
type Call = Awaited<ReturnType<typeof learner>>;
const inDays = (n: number) => new Date(Date.now() + n * 864e5).toISOString().slice(0, 10);
const newGoal = (deadline: string) => ({ title: 'Learn retrieval well', background: '', dailyMinutes: 60, studyDays: [0, 1, 2, 3, 4, 5, 6], deadline, timezone: 'Asia/Kolkata' });

async function pdf() {
  const d = await PDFDocument.create();
  d.addPage();
  return new Uint8Array(await d.save());
}
async function upload(call: Call, bytes: Uint8Array<ArrayBuffer>, name = 'नोट्स.pdf', chatOnly = false) {
  const f = new FormData();
  if (chatOnly) f.append('chatOnly', 'yes');
  f.append('language', 'en-IN');
  f.append('file', new Blob([bytes]), name);
  return call<DocumentInfo>('POST', '/documents', f);
}
async function ready(call: Call) {
  const up = await upload(call, await pdf());
  expect(up.status).toBe(202);
  await expect.poll(async () => (await call<{ items: DocumentInfo[] }>('GET', '/documents')).body.items[0]?.status, { timeout: 8000 }).toBe('ready');
  return up.body.id;
}

it('challenges an unrealistic goal, then schedules it once it fits', async () => {
  const a = await learner();
  const { body: g } = await a<Goal>('POST', '/goals', newGoal(inDays(5)));
  expect(g).toMatchObject({ status: 'draft', completion: 0, feasibility: { fits: false, neededMinutes: 960 } });
  expect((await a('POST', `/goals/${g.id}/approve`)).status).toBe(422);

  const fixed = await a<Goal>('PATCH', `/goals/${g.id}`, { deadline: g.feasibility.finish });
  expect(fixed.body.feasibility.fits).toBe(true);
  const { body: active } = await a<Goal>('POST', `/goals/${g.id}/approve`);
  expect(active.status).toBe('active');
  expect(active.sessions.filter((s) => s.kind === 'learn').reduce((n, s) => n + s.minutes, 0)).toBe(960);
  expect((await a('POST', `/goals/${g.id}/approve`)).status).toBe(409);
  expect((await a('PATCH', `/goals/${g.id}`, { dailyMinutes: 120 })).status).toBe(409);

  const first = active.sessions[0]!;
  expect((await a<Goal>('PATCH', `/sessions/${first.id}`, { done: true })).body.completion).toBe(Math.round((100 * first.minutes) / 960));

  const b = await learner();
  expect((await b<{ goal: null }>('GET', '/goal')).body.goal).toBeNull();
  expect((await b('PATCH', `/sessions/${first.id}`, { done: false })).status).toBe(404);
  expect((await b('POST', `/goals/${g.id}/approve`)).status).toBe(404);
  expect((await b('PUT', `/goals/${g.id}/topics`, { topics: [{ title: 'Mine', objective: 'Now', minutes: 60, requires: [] }] })).status).toBe(404);
});

it('still builds a plan when thinking runs out of room', async () => {
  sim.thinkingFails = true;
  expect((await (await learner())<Goal>('POST', '/goals', newGoal(inDays(60)))).body.topics).toHaveLength(8);
});

it('rejects prerequisite loops and past deadlines', async () => {
  const a = await learner();
  expect((await a('POST', '/goals', newGoal(inDays(-2)))).status).toBe(400);
  const { body: g } = await a<Goal>('POST', '/goals', newGoal(inDays(60)));
  const t = (requires: number[]) => ({ title: 'Topic', objective: 'Do it', minutes: 60, requires });
  expect((await a('PUT', `/goals/${g.id}/topics`, { topics: [t([1]), t([0])] })).status).toBe(422);
  expect((await a('PUT', `/goals/${g.id}/topics`, { topics: [t([7])] })).status).toBe(400);
  expect((await a<Goal>('PUT', `/goals/${g.id}/topics`, { topics: [t([]), t([0])] })).body.topics).toHaveLength(2);
});

it('reads a document and cites it, privately', async () => {
  const [a, b] = await Promise.all([learner(), learner()]);
  const id = await ready(a);
  expect((await a<{ items: DocumentInfo[] }>('GET', '/documents')).body.items[0]).toMatchObject({ name: 'नोट्स.pdf', pageCount: 1 });

  const { body } = await a<Answer>('POST', '/documents/answers', { question: 'What does overlap do?', documentIds: [] });
  expect(body).toMatchObject({ grounding: 'grounded', parts: [{ citation: { documentId: id, page: 1, quote: SENTENCE } }] });
  expect((await a<{ blocks: { text: string }[] }>('GET', `/documents/${id}/pages/1`)).body.blocks[1]!.text).toBe(SENTENCE);

  expect((await b('GET', `/documents/${id}/pages/1`)).status).toBe(404);
  expect((await b('DELETE', `/documents/${id}`)).status).toBe(404);
  expect((await b('POST', '/documents/answers', { question: 'What does overlap do?', documentIds: [id] })).status).toBe(409);
  expect((await b<{ items: [] }>('GET', '/documents/answers')).body.items).toEqual([]);
});

it('says "not found" when a quote is invented or the sources do not answer', async () => {
  const a = await learner();
  await ready(a);
  const ask = async () => (await a<Answer>('POST', '/documents/answers', { question: 'Which database is cheapest?', documentIds: [] })).body;
  sim.answer = { evidence: [], answerable: true, sentences: [{ text: 'Brand X is cheapest.', source: 1, quote: 'Brand X costs the least of all' }] };
  expect(await ask()).toMatchObject({ grounding: 'not_found', parts: [] });
  sim.answer = { evidence: [], answerable: false, sentences: [] };
  expect(await ask()).toMatchObject({ grounding: 'not_found', parts: [] });
});

it('falls back to word search when embeddings fail, and records the failure', async () => {
  const a = await learner();
  await ready(a);
  sim.embeddingsDown = true;
  expect((await a<Answer>('POST', '/documents/answers', { question: 'What does overlap do?', documentIds: [] })).body.grounding).toBe('grounded');
  const r = (await app.get<Db>(DB).execute(sql`select s.name, s.status, s.error_class, r.status as run from run_steps s join runs r on r.id = s.run_id where s.status = 'failed' and s.name <> 'Think through the goal'`)) as unknown as { rows: unknown[] };
  expect(r.rows).toEqual([{ name: 'Search by meaning', status: 'failed', error_class: 'permanent', run: 'succeeded' }]);
});

it('rejects bad files and repeats, and deletes everything with a document', async () => {
  const a = await learner();
  const text = new TextEncoder();
  expect((await upload(a, text.encode('<script>'), 'x.pdf')).status).toBe(415);
  expect((await upload(a, text.encode('%PDF-1.7 broken'))).status).toBe(422);
  expect((await upload(a, new Uint8Array(16 * 1024 * 1024))).status).toBe(413);
  const bytes = await pdf();
  const { body } = await upload(a, bytes);
  expect((await upload(a, bytes)).status).toBe(409);
  await expect.poll(async () => (await a<{ items: DocumentInfo[] }>('GET', '/documents')).body.items[0]?.status, { timeout: 8000 }).toBe('ready');
  expect((await a('DELETE', `/documents/${body.id}`)).status).toBe(200);
  const left = (await app.get<Db>(DB).execute(sql`select (select count(*) from chunks where document_id = ${body.id})::int + (select count(*) from document_pages where document_id = ${body.id})::int as n`)) as unknown as { rows: { n: number }[] };
  expect(left.rows[0]!.n).toBe(0);
});

it('recovers when the model gets stuck writing blank lines, and records what happened', async () => {
  const a = await learner();
  await ready(a);
  for (const stuck of [1, 2]) {
    sim.stuck = stuck;
    expect((await a<Answer>('POST', '/documents/answers', { question: 'What does overlap do?', documentIds: [] })).body.grounding).toBe('grounded');
    expect(sim.stuck).toBe(0);
  }
  sim.stuck = 3;
  expect((await a<{ error: { retryable: boolean } }>('POST', '/documents/answers', { question: 'What does overlap do?', documentIds: [] })).body.error.retryable).toBe(true);
  const r = (await app.get<Db>(DB).execute(sql`select count(*)::int as n, min(cost_inr) as cost from model_calls where error_class = 'model' and run_id in (select run_id from run_steps where name = 'Write and check the answer')`)) as unknown as { rows: { n: number; cost: number }[] };
  expect(r.rows[0]!.n).toBe(6);
  expect(r.rows[0]!.cost).toBeCloseTo(0.0708, 4);
});

it('stops spending at the budget, even for a new visitor, and keeps the rest working', async () => {
  const a = await learner();
  await ready(a);
  config.SARVAM_BUDGET_INR = 0.01;
  try {
    const b = await learner();
    expect((await b('POST', '/goals', newGoal(inDays(60)))).status).toBe(503);
    expect((await upload(b, await pdf())).status).toBe(503);
    expect((await a('GET', '/documents')).status).toBe(200);
  } finally {
    config.SARVAM_BUDGET_INR = 600;
  }
});

it('refuses a document that would pass one visitor\'s daily limit', async () => {
  const d = await PDFDocument.create();
  for (let i = 0; i < 80; i++) d.addPage();
  const a = await learner();
  await app.get<Db>(DB).execute(sql`insert into model_calls (user_id, capability, model, attempt, status, latency_ms, cost_inr) select id, 'chat', 'x', 1, 'ok', 1, 10 from users order by created_at desc limit 1`);
  expect((await upload(a, new Uint8Array(await d.save()))).status).toBe(429);
  expect((await upload(a, await pdf())).status).toBe(202);
});

it('takes a second look before saying an answer is not there', async () => {
  const a = await learner();
  await ready(a);
  sim.hasty = true;
  const ask = () => a<Answer>('POST', '/documents/answers', { question: 'What does overlap do?', documentIds: [] });
  expect((await ask()).body.grounding).toBe('grounded');
  // A second look still cannot invent support.
  sim.answer = { evidence: [], answerable: true, sentences: [{ text: 'Made up.', source: 1, quote: 'words that are nowhere in the source' }] };
  expect((await ask()).body.grounding).toBe('not_found');
});

describe('assistant', () => {
  it.each([['1.5 hours on weekdays', 90], ['2h daily', 120], ['1 hour 30 min', 90], ['रोज 2 घंटे', 120], ['in 6 weeks', null]])('reads the time in "%s"', (text, minutes) => expect(dailyTime(text)).toBe(minutes));

  const ask = (a: Call, message: string, more = {}) =>
    a<AssistantReply>('POST', '/assistant', { message, page: '/', timezone: 'Asia/Kolkata', history: [], form: null, selected: [], ...more }).then((r) => r.body);

  it('fills the goal form, marks what it assumed, and saves nothing', async () => {
    const a = await learner();
    sim.intent = { action: 'fill_goal', title: 'Learn SQL for analytics', background: 'Knows Excel', daily_minutes: 100, deadline_in_days: 42 };
    const p = (await ask(a, 'x')).proposal;
    if (p?.kind !== 'goal') throw new Error('Expected a goal');
    expect(p.form).toMatchObject({ title: 'Learn SQL for analytics', dailyMinutes: 90, studyDays: [1, 2, 3, 4, 5, 6] });
    expect(p.rows.filter((r) => r.assumed).map((r) => r.label)).toEqual(['Study days']);
    expect((await a<{ goal: null }>('GET', '/goal')).body.goal).toBeNull();
    // A follow-up keeps what is already on the form.
    sim.intent = { action: 'fill_goal', study_days: [6, 0, 9] };
    const q = (await ask(a, 'x', { form: p.form })).proposal;
    expect(q?.kind === 'goal' && q.form).toEqual({ ...p.form, studyDays: [0, 6] });
  });

  it('asks for the level, the time and the deadline, one at a time, and takes follow-ups', async () => {
    const a = await learner();
    sim.intent = { action: 'fill_goal', title: 'Become an AI engineer' };
    const first = await ask(a, 'I want to become an AI engineer');
    expect(first).toMatchObject({ proposal: null, asking: { slot: 'level', draft: { title: 'Become an AI engineer' }, choices: expect.arrayContaining(['Complete beginner']) } });
    // Said out of turn, it is still kept, and no model is needed to read it.
    sim.intent = null;
    sim.chatDown = true;
    const later = await ask(a, 'in 30 days', { form: first.asking!.draft, asking: 'level' });
    expect(later.asking).toMatchObject({ slot: 'level', draft: { title: 'Become an AI engineer', deadline: expect.any(String) } });
    const level = await ask(a, 'Complete beginner', { form: later.asking!.draft, asking: 'level' });
    expect(level.asking).toMatchObject({ slot: 'time', draft: { background: 'Complete beginner' } });
    const done = await ask(a, '2 h a day', { form: level.asking!.draft, asking: 'time' });
    if (done.proposal?.kind !== 'goal') throw new Error('Expected a goal');
    expect(done.proposal.form).toMatchObject({ title: 'Become an AI engineer', background: 'Complete beginner', dailyMinutes: 120, deadline: later.asking!.draft.deadline });
    // With the preview open, a new length changes the goal, not some older plan.
    const longer = await ask(a, 'make it 3 months', { form: done.proposal.form, asking: 'preview' });
    expect(longer.proposal?.kind === 'goal' && longer.proposal.form.deadline > done.proposal.form.deadline).toBe(true);
    sim.chatDown = false;
    // The model may call it a plan change. While a goal is being described, it is about that goal.
    sim.intent = { action: 'change_plan', daily_minutes: 180 };
    expect((await ask(a, 'I could do three hours', { form: done.proposal.form, asking: 'preview' })).proposal).toMatchObject({ kind: 'goal', form: { dailyMinutes: 180, title: 'Become an AI engineer' } });
    sim.intent = null;
  });

  it('answers a side question while a goal is being described', async () => {
    const a = await learner();
    const r = await ask(a, 'How much did I study this week?', { form: { title: 'Become an AI engineer' }, asking: 'level' });
    expect(r).toMatchObject({ proposal: null, asking: null, sources: ['records'] });
  });

  it('sets a deadline itself when asked, with a week to spare', async () => {
    const a = await learner();
    const r = await ask(a, 'you decide', { form: { title: 'Become an AI engineer', background: 'Complete beginner', dailyMinutes: 120 }, asking: 'deadline' });
    if (r.proposal?.kind !== 'goal') throw new Error('Expected a goal');
    expect(r.proposal.form.openDeadline).toBe(true);
    const g = (await a<Goal>('POST', '/goals', { ...r.proposal.form, timezone: 'Asia/Kolkata' })).body;
    expect(g.feasibility.fits).toBe(true);
    expect(Date.parse(g.deadline) - Date.parse(g.feasibility.finish)).toBe(7 * 86_400_000);
  });

  it('previews plan and topic changes that the ordinary endpoints accept', async () => {
    const a = await learner();
    const g = (await a<Goal>('POST', '/goals', newGoal(inDays(60)))).body;
    sim.intent = { action: 'change_plan', daily_minutes: 9999 };
    const p = (await ask(a, 'x')).proposal;
    if (p?.kind !== 'plan') throw new Error('Expected a plan change');
    expect(p.change).toEqual({ dailyMinutes: 480 });
    expect((await a<Goal>('PATCH', `/goals/${g.id}`, p.change)).body.dailyMinutes).toBe(480);
    sim.intent = { action: 'change_topics', topics: [{ number: 2, hours: 0, remove: true }, { number: 99, hours: 1, remove: true }], new_topics: [{ title: 'Testing', objective: '', hours: 0 }] };
    const t = (await ask(a, 'x')).proposal;
    if (t?.kind !== 'topics') throw new Error('Expected topics');
    expect(t.topics).toHaveLength(8);
    expect((await a<Goal>('PUT', `/goals/${g.id}/topics`, { topics: t.topics })).body.topics.at(-1)!.title).toBe('Testing');
    sim.intent = { action: 'approve_plan', reply: 'Your plan is approved.' };
    const v = await ask(a, 'x');
    expect(v.proposal?.kind).toBe('approve');
    expect(v.reply).not.toContain('approved');
    expect((await a<{ goal: Goal }>('GET', '/goal')).body.goal.status).toBe('draft');
  });

  it('moves documents into folders and never reaches another learner', async () => {
    const a = await learner();
    const id = await ready(a);
    sim.intent = { action: 'move_documents', documents: [1, 7], folder: 'Biology' };
    const p = (await ask(a, 'x')).proposal;
    if (p?.kind !== 'move') throw new Error('Expected a move');
    expect(p.documentIds).toEqual([id]);
    const b = await learner();
    expect((await ask(b, 'x')).proposal).toBeNull();
    expect((await b('PATCH', `/documents/${id}`, { folder: 'Mine' })).status).toBe(404);
    expect((await a<DocumentInfo>('PATCH', `/documents/${id}`, { folder: p.folder, name: 'Cells' })).body).toMatchObject({ folder: 'Biology', name: 'Cells', preview: SENTENCE });
    sim.intent = null;
    // Nothing chosen: no document is searched, and a question about one says how to choose it.
    expect(await ask(a, 'What does overlap do?')).toMatchObject({ sources: ['general'], answer: null });
    expect((await ask(a, 'What do my documents say about overlap?')).reply).toContain('Choose the document first');
    const found = async (call: typeof a, q: string) => (await call<{ items: { page: number; hit: string; before: string }[] }>('GET', `/documents/find?q=${encodeURIComponent(q)}`)).body.items;
    const word = SENTENCE.split(' ').slice(1, 3).join(' ');
    expect(await found(a, word.toUpperCase())).toMatchObject([{ documentId: id, page: 1, hit: word }]);
    expect([await found(b, word), await found(a, '%'), await found(a, '100%_nothing')]).toEqual([[], [], []]);
    const mine = await ask(a, 'What does overlap do?', { selected: [id] });
    expect(mine).toMatchObject({ sources: ['documents'], answer: { grounding: 'grounded' } });
    expect(mine.reply).toBe(mine.answer!.parts.map((p) => p.text).join(' '));
    // A simpler or fuller answer still says only what the file says.
    for (const answer of ['simple', 'detailed'] as const) {
      const r = await ask(a, 'What does overlap do?', { selected: [id], style: { think: 'deep', answer } });
      expect(r.sources).toEqual(['documents']);
      expect(r.reply).toBe(r.answer!.parts.map((p) => p.text).join(' '));
    }
    sim.answer = { evidence: [], answerable: false, sentences: [] };
    sim.steps = [{ tool: 'finish', text: 'Photosynthesis makes sugar from light.', own_knowledge: true }];
    const none = await ask(a, 'What is photosynthesis?', { selected: [id] });
    expect(none).toMatchObject({ sources: [], answer: null });
    expect(none.reply).toContain('not find that in the documents you chose');
    expect(await ask(b, 'What does overlap do?')).toMatchObject({ sources: ['general'], answer: null });
  });
});

it('keeps a spoken note as a document that can be asked about', async () => {
  const a = await learner();
  const note = { name: 'My joins note', text: `${SENTENCE}\nA second line about joins.`, folder: 'Notes', language: 'en-IN' };
  const made = await a<DocumentInfo>('POST', '/documents/notes', note);
  expect(made.status).toBe(202);
  const { id } = made.body;
  await expect.poll(async () => (await a<{ items: DocumentInfo[] }>('GET', '/documents')).body.items[0]!.status).toBe('ready');
  expect((await a<{ items: DocumentInfo[] }>('GET', '/documents')).body.items[0]).toMatchObject({ name: 'My joins note', folder: 'Notes', picture: false, pageCount: 1 });
  expect((await a<{ blocks: { text: string }[] }>('GET', `/documents/${id}/pages/1`)).body.blocks.map((b) => b.text)).toEqual([SENTENCE, 'A second line about joins.']);
  expect((await a<{ items: string[] }>('GET', '/documents/folders')).body.items).toContain('Notes');
  expect((await a('POST', '/documents/notes', note)).status).toBe(409);
  expect((await a('POST', '/documents/notes', { ...note, text: 'short' })).status).toBe(400);
  expect((await a('POST', '/documents/notes', { ...note, language: 'xx' })).status).toBe(400);
  expect((await a('POST', `/documents/${id}/look`, { question: 'What is it?', image: `data:image/png;base64,${'A'.repeat(200)}` })).status).toBeGreaterThanOrEqual(400);
  expect((await (await learner())('GET', `/documents/${id}/pages/1`)).status).toBe(404);
  expect((await a<Answer>('POST', '/documents/answers', { question: 'What does overlap do?', documentIds: [id] })).body).toMatchObject({ grounding: 'grounded', parts: [{ citation: { documentId: id, page: 1 } }] });
});

describe('a file attached to a chat', () => {
  type List = { items: DocumentInfo[] };
  const list = async (call: Call, path = '/documents/attached') => (await call<List>('GET', path)).body.items;
  const attach = async (call: Call, bytes: Uint8Array<ArrayBuffer>, name = 'letter.pdf') => {
    const up = await upload(call, bytes, name, true);
    expect(up.status).toBe(202);
    await expect.poll(async () => (await list(call)).find((d) => d.id === up.body.id)?.status, { timeout: 8000 }).toBe('ready');
    return up.body;
  };
  const about = (call: Call, selected: string[], more = {}) => call<AssistantReply>('POST', '/assistant', { message: 'What does overlap do?', page: '/', timezone: 'UTC', history: [], form: null, selected, ...more }).then((r) => r.body);

  it('answers from it without saving it, and never for another learner', async () => {
    const [a, b] = [await learner(), await learner()];
    const { id, keepUntil } = await attach(a, await pdf());
    expect(new Date(keepUntil!).getTime()).toBeGreaterThan(Date.now() + 23 * 3600_000);
    expect(await list(a, '/documents')).toEqual([]);
    expect((await a<{ items: { kind: string }[] }>('GET', '/assistant/things')).body.items.filter((t) => t.kind === 'document')).toEqual([]);

    const chat = (await a<{ id: string }>('POST', '/chats', { topicId: null })).body.id;
    expect(await about(a, [id], { chatId: chat })).toMatchObject({ sources: ['documents'], answer: { grounding: 'grounded', parts: [{ citation: { documentId: id, page: 1 } }] } });
    expect((await a<{ messages: { files: string[] }[] }>('GET', `/chats/${chat}`)).body.messages.map((m) => m.files)).toEqual([['letter.pdf'], []]);
    // Not chosen, so it is as if it were not there. Its quotes are not in the list of answers either.
    expect((await about(a, [])).answer).toBeNull();
    expect((await a<{ items: [] }>('GET', '/documents/answers')).body.items).toEqual([]);

    expect(await list(b)).toEqual([]);
    expect((await about(b, [id])).answer).toBeNull();
    expect((await b('PATCH', `/documents/${id}`, { keep: true })).status).toBe(404);
  });

  it('is removed when its time is over, and stays when it is kept', async () => {
    const a = await learner();
    const db = app.get<Db>(DB);
    const [gone, kept] = [await attach(a, await pdf()), await attach(a, new Uint8Array([...(await pdf()), 10]))];
    expect((await a<DocumentInfo>('PATCH', `/documents/${kept.id}`, { keep: true })).body.keepUntil).toBeNull();
    await db.update(documents).set({ keepUntil: new Date(Date.now() - 1000) }).where(eq(documents.id, gone.id));
    expect(await list(a)).toEqual([]);
    expect((await a('POST', '/documents/answers', { question: 'What does overlap do?', documentIds: [gone.id] })).status).toBe(409);
    await app.get(DocumentService).tidy();
    expect((await list(a, '/documents')).map((d) => d.id)).toEqual([kept.id]);
    expect(await db.select({ id: chunks.id }).from(chunks).where(eq(chunks.documentId, gone.id))).toEqual([]);
  });

  it('is saved when it is put in a folder', async () => {
    const a = await learner();
    const { id } = await attach(a, await pdf());
    sim.intent = { action: 'move_documents', documents: [], folder: 'Letters' };
    const p = (await about(a, [id], { message: 'put this in a folder called Letters' })).proposal;
    expect(p).toMatchObject({ kind: 'move', documentIds: [id], folder: 'Letters' });
    expect((await a<DocumentInfo>('PATCH', `/documents/${id}`, { folder: 'Letters' })).body).toMatchObject({ folder: 'Letters', keepUntil: null });
    expect((await list(a, '/documents')).map((d) => d.id)).toEqual([id]);
  });

  it('is not read a second time when it is here already, and has its own limits', async () => {
    const a = await learner();
    const bytes = await pdf();
    const { id } = await attach(a, bytes);
    expect((await upload(a, bytes, 'letter.pdf', true)).body.id).toBe(id);
    // Added on the Documents page, the same file is simply kept.
    expect((await upload(a, bytes)).body).toMatchObject({ id, keepUntil: null });
    expect((await upload(a, bytes, 'letter.pdf', true)).body).toMatchObject({ id, keepUntil: null });
    expect((await upload(a, bytes)).status).toBe(409);
    const d = await PDFDocument.create();
    for (let i = 0; i < 21; i++) d.addPage();
    const long = await upload(a, new Uint8Array(await d.save()), 'long.pdf', true);
    expect(long.status).toBe(413);
    await Promise.all([1, 2, 3, 4, 5].map((i) => attach(a, new Uint8Array([...bytes, ...Array<number>(i).fill(10)]))));
    expect((await upload(a, new Uint8Array([...bytes, 32]), 'sixth.pdf', true)).status).toBe(409);
  }, 15_000);

  it('gives every chosen document a turn', async () => {
    const a = await learner();
    const [one, two] = [await attach(a, await pdf(), 'one.pdf'), await attach(a, new Uint8Array([...(await pdf()), 10]), 'two.pdf')];
    const db = app.get<Db>(DB);
    // The first is long, and every passage in it fits the question better than the only one of the second.
    const [first] = await db.select().from(chunks).where(eq(chunks.documentId, one.id));
    const { id: _, ...copy } = first!;
    await db.insert(chunks).values(Array.from({ length: 40 }, (__, i) => ({ ...copy, content: `Overlap overlap overlap ${i}. ${SENTENCE}` })));
    sim.answer = { evidence: [], answerable: true, sentences: [{ text: 'It protects sentences.', source: 2, quote: SENTENCE }] };
    const r = await a<Answer>('POST', '/documents/answers', { question: 'What does overlap do?', documentIds: [one.id, two.id] });
    expect(r.body.parts[0]!.citation.documentName).toBe('two.pdf');
  });
});

it('makes empty folders, keeps them, and never deletes documents with one', async () => {
  const a = await learner();
  const b = await learner();
  const folders = async (who: typeof a) => (await who<{ items: string[] }>('GET', '/documents/folders')).body.items;
  expect((await a('POST', '/documents/folders', { name: '  Unit 1/2 & notes ' })).status).toBe(201);
  expect(await folders(a)).toEqual(['Unit 1/2 & notes']);
  expect(await folders(b)).toEqual([]);
  expect((await a('POST', '/documents/folders', { name: 'unit 1/2 & NOTES' })).status).toBe(409);
  expect((await a('POST', '/documents/folders', { name: ' ' })).status).toBe(400);
  const id = await ready(a);
  await a('PATCH', `/documents/${id}`, { folder: 'Biology' });
  await a('PATCH', `/documents/${id}`, { folder: 'Unit 1/2 & notes' });
  expect(await folders(a)).toEqual(['Biology', 'Unit 1/2 & notes']);
  await b('DELETE', `/documents/folders/${encodeURIComponent('Unit 1/2 & notes')}`);
  expect((await a<{ items: DocumentInfo[] }>('GET', '/documents')).body.items[0]!.folder).toBe('Unit 1/2 & notes');
  expect((await a('DELETE', `/documents/folders/${encodeURIComponent('Unit 1/2 & notes')}`)).status).toBe(200);
  expect(await folders(a)).toEqual(['Biology']);
  expect((await a<{ items: DocumentInfo[] }>('GET', '/documents')).body.items[0]).toMatchObject({ id, folder: '' });
});

it('keeps folders inside folders, and moves everything along when one is renamed or removed', async () => {
  const a = await learner();
  const list = async () => (await a<{ items: string[] }>('GET', '/documents/folders')).body.items;
  const at = async () => (await a<{ items: DocumentInfo[] }>('GET', '/documents')).body.items[0]!.folder;
  const on = (name: string) => `/documents/folders/${encodeURIComponent(name)}`;
  // Putting a document deep down makes the folders around it.
  const id = await ready(a);
  expect((await a<DocumentInfo>('PATCH', `/documents/${id}`, { folder: ' SQL /  Joins / SQL ' })).body.folder).toBe('SQL / Joins / SQL');
  expect(await list()).toEqual(['SQL', 'SQL / Joins', 'SQL / Joins / SQL']);
  await a('POST', '/documents/folders', { name: 'SQLite' });
  expect((await a('PATCH', on('SQL'), { name: 'SQL / Joins / x' })).status).toBe(409);
  expect((await a('PATCH', on('SQL'), { name: 'sqlite' })).status).toBe(409);
  expect((await a('PATCH', on('Nothing'), { name: 'x' })).status).toBe(404);
  expect((await a('PATCH', on('SQL'), { name: 'A / B / C' })).status).toBe(400);
  expect((await a('POST', '/documents/folders', { name: 'a / b / c / d / e' })).status).toBe(400);
  expect((await a('PATCH', on('SQL'), { name: 'Data' })).status).toBe(200);
  expect(await list()).toEqual(['Data', 'Data / Joins', 'Data / Joins / SQL', 'SQLite']);
  expect(await at()).toBe('Data / Joins / SQL');
  // What is inside moves up one level, and nothing is deleted.
  await a('DELETE', on('Data / Joins'));
  expect(await list()).toEqual(['Data', 'Data / SQL', 'SQLite']);
  expect(await at()).toBe('Data / SQL');
  await a('DELETE', on('Data'));
  expect(await list()).toEqual(['SQL', 'SQLite']);
  expect(await at()).toBe('SQL');
});

it('dates finished study, and lets only the owner download the original', async () => {
  const a = await learner();
  const g = (await a<Goal>('POST', '/goals', newGoal(inDays(60)))).body;
  const s = (await a<Goal>('POST', `/goals/${g.id}/approve`)).body.sessions[0]!;
  expect((await a<Goal>('PATCH', `/sessions/${s.id}`, { done: true })).body.sessions[0]).toMatchObject({ done: true, doneOn: g.today });
  // Marking it again keeps the first date.
  await app.get<Db>(DB).update(studySessions).set({ doneOn: '2026-01-05' }).where(eq(studySessions.id, s.id));
  expect((await a<Goal>('PATCH', `/sessions/${s.id}`, { done: true })).body.sessions[0]!.doneOn).toBe('2026-01-05');
  expect((await a<Goal>('PATCH', `/sessions/${s.id}`, { done: false })).body.sessions[0]!.doneOn).toBeNull();
  // A page left open on the older plan cannot change it.
  expect((await a('POST', `/goals/${g.id}/replan`, { version: 1, dailyMinutes: 180 })).status).toBe(200);
  expect((await a('PATCH', `/sessions/${s.id}`, { done: true })).status).toBe(404);
  const { cookie } = await account(base, config.WEB_ORIGIN);
  const bytes = await pdf();
  const f = new FormData();
  f.append('language', 'en-IN');
  f.append('file', new Blob([bytes]), 'notes.pdf');
  const up = (await (await fetch(`${base}/documents`, { method: 'POST', headers: { cookie, origin: config.WEB_ORIGIN }, body: f })).json()) as DocumentInfo;
  const file = await fetch(`${base}/documents/${up.id}/file`, { headers: { cookie } });
  expect(file.headers.get('content-disposition')).toContain('attachment');
  expect(new Uint8Array(await file.arrayBuffer())).toEqual(bytes);
  expect((await a('GET', `/documents/${up.id}/file`)).status).toBe(404);
});

it('answers a question about a picture, and forgets what was read when the document is deleted', async () => {
  const a = await learner();
  // One white dot, which is a complete PNG.
  const png = Uint8Array.from(Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8/5+hHgAHggJ/PchI7wAAAABJRU5ErkJggg==', 'base64'));
  const up = await upload(a, png, 'diagram.png');
  expect([up.status, up.body.picture]).toEqual([202, true]);
  const image = 'data:image/jpeg;base64,/9j/4AAQ';
  const look = (call: Call, id: string, body: object) => call<{ text: string }>('POST', `/documents/${id}/look`, body);
  const r = await look(a, up.body.id, { question: 'What is joined?', image });
  expect([r.status, r.body.text]).toEqual([200, 'Two boxes, orders and payments, joined by an arrow.']);
  expect((await look(a, up.body.id, { question: 'What is joined?', image: 'https://example.com/a.jpg' })).status).toBe(400);
  expect((await look(await learner(), up.body.id, { question: 'What is joined?', image })).status).toBe(404);
  const doc = await upload(a, await pdf());
  expect((await look(a, doc.body.id, { question: 'What is joined?', image })).status).toBe(409);
  const run = (await a<{ items: { id: string; kind: string }[] }>('GET', '/runs')).body.items.find((x) => x.kind === 'Look at a picture')!;
  const seen = async () => JSON.stringify((await a('GET', `/runs/${run.id}`)).body);
  expect(await seen()).toContain('"output":"Two boxes');
  await a('DELETE', `/documents/${up.body.id}`);
  expect(await seen()).not.toContain('"output":"Two boxes');
});
