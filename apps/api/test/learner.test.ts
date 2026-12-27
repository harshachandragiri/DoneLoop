import type { INestApplication } from '@nestjs/common';
import type { AssistantReply, Check, ChatInfo, ChatLog, ConceptInfo, Goal, LearningResults, Lesson, Preferences, RunCosts, RunDetail, RunInfo, TopicTest } from '@doneloop/shared';
import { count, eq, inArray } from 'drizzle-orm';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { createApp } from '../src/app.ts';
import { loadConfig } from '../src/config.ts';
import { DB, type Db } from '../src/db/db.ts';
import { chats, checks, evidence, tests } from '../src/db/schema.ts';
import { leans } from '../src/learner/learner.ts';
import { root, stand, type Seen } from '../src/learner/understanding.ts';
import { repeats } from '../src/assistant/chats.ts';
import { unmark } from '../src/documents/text.ts';
import { account } from './account.ts';
import { simulator, SPOKEN } from './simulator.ts';

const sim = simulator();
const sent: { messages: { content: string }[] }[] = [];
const ORIGIN = 'http://localhost:55173';
let app: INestApplication;
let base: string;
let db: Db;
beforeAll(async () => {
  const spy = (async (url: string, init: RequestInit) => {
    if (typeof init.body === 'string' && init.body.includes('"messages"')) sent.push(JSON.parse(init.body) as (typeof sent)[number]);
    return sim.fetch(url, init);
  }) as typeof fetch;
  app = await createApp({ ...loadConfig(), WEB_ORIGIN: ORIGIN, SARVAM_API_KEY: 'test-key' }, spy);
  await app.listen(0, '127.0.0.1');
  base = `${await app.getUrl()}/api/v1`;
  db = app.get<Db>(DB);
});
afterAll(() => app.close());
beforeEach(() => {
  Object.assign(sim, { intent: null, steps: [], thoughts: [], conceptsDown: false, rewritten: null });
  sent.length = 0;
});

async function learner() {
  const { cookie, me } = await account(base, ORIGIN);
  const call = async <T>(method: string, path: string, body?: unknown): Promise<{ status: number; body: T }> => {
    const res = await fetch(base + path, { method, headers: { cookie, origin: ORIGIN, ...(body ? { 'content-type': 'application/json' } : {}) }, body: body ? JSON.stringify(body) : undefined });
    return { status: res.status, body: (await res.json()) as T };
  };
  return Object.assign(call, { id: me.id });
}
type Call = Awaited<ReturnType<typeof learner>>;
async function active(call: Call) {
  const { body: g } = await call<Goal>('POST', '/goals', { title: 'Learn retrieval well', background: '', dailyMinutes: 120, studyDays: [0, 1, 2, 3, 4, 5, 6], deadline: new Date(Date.now() + 40 * 864e5).toISOString().slice(0, 10), timezone: 'UTC' });
  return (await call<Goal>('POST', `/goals/${g.id}/approve`)).body;
}
/** `right` says, for each question, whether to answer it correctly. */
async function finish(call: Call, topicId: string, right: (i: number) => boolean) {
  Object.assign(sim, { mistakeDown: true, sceneDown: true });
  const c = (await call<Check>('POST', '/checks', { topicId })).body;
  const [row] = await db.select().from(checks).where(eq(checks.id, c.id));
  await call('POST', `/checks/${c.id}/quiz`, { answers: row!.questions.map((q, i) => ({ choice: right(i) ? q.correct : (q.correct + 1) % 4, sure: 3 })) });
  await call('POST', `/checks/${c.id}/talk`, { text: SPOKEN, spoken: true });
  let now: Check;
  do now = (await call<Check>('POST', `/checks/${c.id}/talk`, { text: SPOKEN, spoken: true })).body;
  while (now.status === 'talk');
  return now;
}
const known = (call: Call) => call<{ items: ConceptInfo[] }>('GET', '/learner/concepts').then((r) => r.body.items);
const ask = (call: Call, message: string, history: object[] = []) => call<AssistantReply>('POST', '/assistant', { message, page: '/', timezone: 'UTC', history, form: null, selected: [] }).then((r) => r.body);

describe('rules', () => {
  const seen = (attemptId: string, result: Seen['result'], misconception: string | null = null): Seen => ({ conceptId: 'c', attemptId, result, misconception });
  it('judges a concept by the latest attempt', () => {
    expect(stand([])).toBeNull();
    expect(stand([seen('1', 'wrong', 'x'), seen('2', 'shown')])).toEqual({ state: 'strong', misconception: null });
    expect(stand([seen('1', 'shown'), seen('2', 'shown'), seen('2', 'missing')])).toEqual({ state: 'weak', misconception: null });
  });
  it('finds the weak concept furthest back, and survives a loop', () => {
    const requires = new Map([['rag', ['search']], ['search', ['vectors', 'words']], ['vectors', ['numbers']], ['numbers', ['rag']]]);
    expect(root('rag', requires, new Set(['rag', 'search', 'vectors']))).toBe('vectors');
    expect(root('rag', requires, new Set(['rag', 'numbers']))).toBe('numbers');
    expect(root('rag', requires, new Set(['rag']))).toBeNull();
  });
  it.each([['explain that again', true], ['why?', true], ['And the second one?', true], ['open my progress', false], ['What is the difference between a left join and an inner join in SQL?', false]])('knows whether "%s" leans on earlier messages', (m, yes) => expect(leans(m)).toBe(yes));
});

it('keeps preferences for one learner, and refuses unknown fields', async () => {
  const [a, b] = await Promise.all([learner(), learner()]);
  const mine: Preferences = { about: 'I am an accountant', purpose: 'A data job', style: 'examples', references: [] };
  expect((await a('PUT', '/learner/preferences', mine)).body).toEqual(mine);
  expect((await a('GET', '/learner/preferences')).body).toEqual(mine);
  expect((await b('GET', '/learner/preferences')).body).toEqual({ about: '', purpose: '', style: 'direct', references: [] });
  expect((await a('PUT', '/learner/preferences', { ...mine, admin: true })).status).toBe(400);
  // A document that is gone does not keep its place among the references.
  await a('PUT', '/learner/preferences', { ...mine, references: [crypto.randomUUID()] });
  expect((await a<Preferences>('GET', '/learner/preferences')).body.references).toEqual([]);
  await active(a);
  expect(sent[0]!.messages[1]!.content).toContain('I am an accountant');
});

describe('concepts', () => {
  it('records what each attempt shows, keeps links backwards, and hides ideas until a check is finished', async () => {
    const a = await learner();
    const g = await active(a);
    const [one, two] = g.topics;
    await a('POST', '/checks', { topicId: one!.id });
    expect(await known(a)).toEqual([]);
    await finish(a, one!.id, () => false);
    const first = await known(a);
    expect(first).toHaveLength(3);
    expect(first.every((c) => c.state === 'weak' && c.misconception?.startsWith('Wrong'))).toBe(true);
    // The first concept claimed to build on a later one, and on an earlier topic that does not exist.
    expect(first.map((c) => c.requires)).toEqual([[], [first[0]!.id], [first[1]!.id]]);
    expect(first[2]!.startsAt).toBe(first[0]!.id);
    // The next topic rests on this one, so its weak concepts lead back here.
    await finish(a, two!.id, () => false);
    expect((await known(a)).find((c) => c.topicId === two!.id)!.startsAt).toBe(first[0]!.id);
    const words = await db.select().from(evidence).where(eq(evidence.userId, a.id));
    expect(words.some((w) => w.source === 'teach' && w.quote === SPOKEN)).toBe(true);
    // Learning it later counts, and the ideas stay the same so attempts can be compared.
    await finish(a, one!.id, () => true);
    const later = (await known(a)).filter((c) => c.topicId === one!.id);
    expect(later.map((c) => c.id)).toEqual(first.map((c) => c.id));
    expect(later[0]!.state).toBe('strong');
    const b = await learner();
    expect(await known(b)).toEqual([]);
  }, 20_000);
  it('tells lessons and the assistant what is weak', async () => {
    const a = await learner();
    const g = await active(a);
    await finish(a, g.topics[0]!.id, () => false);
    sent.length = 0;
    await a<Lesson>('POST', '/checks/explain', { topicId: g.topics[0]!.id, about: null, language: 'en-IN' });
    expect(sent.find((s) => s.messages[0]!.content.startsWith('Teach one idea'))!.messages[1]!.content).toMatch(/Still weak on: First idea \(they believed: "Wrong/);
    await ask(a, 'What is a vector?');
    expect(sim.thoughts.at(-1)![0]!.content).toContain('Still weak on: First idea');
  });
  it('still gives a check when concepts cannot be written', async () => {
    const a = await learner();
    const g = await active(a);
    sim.conceptsDown = true;
    expect((await finish(a, g.topics[0]!.id, () => true)).status).toBe('finished');
    expect(await known(a)).toEqual([]);
  });
});

describe('follow-ups', () => {
  const history = [{ from: 'you', text: 'What is a left join?' }, { from: 'assistant', text: 'It keeps every row of the first table.' }];
  it('works out what a follow-up means, and shows it', async () => {
    const a = await learner();
    sim.rewritten = 'Explain a left join again?';
    const r = await ask(a, 'explain that again', history);
    expect(r.steps[0]).toBe('Read your message as: Explain a left join again?');
    const said = sim.thoughts[0]!;
    // The conversation is reference text in one message. As turns of its own it makes the model answer in prose.
    expect(said).toHaveLength(2);
    expect(said[1]!.content).toMatch(/^<conversation>\nThey: /);
    expect(said[1]!.content.endsWith('explain that again\n<meaning>Explain a left join again?</meaning>')).toBe(true);
  });
  it('ignores a rewrite with a number nobody said, and does not rewrite without a conversation', async () => {
    const a = await learner();
    sim.rewritten = 'Explain 7 kinds of join?';
    expect((await ask(a, 'explain that again?', history)).steps.join()).not.toContain('Read your message as');
    await ask(a, 'explain that again?');
    expect(sent.filter((s) => s.messages[0]!.content.includes('one complete request'))).toHaveLength(1);
  });
});

it('removes formatting marks, and never the star in a query', () => {
  expect(unmark('## Joins\n**Left** join: `SELECT * FROM a`\n* one')).toBe('Joins\nLeft join: SELECT * FROM a\n- one');
});

describe('kept chats', () => {
  const say = (call: Call, message: string, chatId?: string) => call<AssistantReply>('POST', '/assistant', { message, page: '/', timezone: 'UTC', history: [], form: null, selected: [], ...(chatId && { chatId }) });
  const list = (call: Call) => call<{ items: ChatInfo[] }>('GET', '/chats').then((r) => r.body.items);

  it('keeps a chat, one for each topic, and shows it to nobody else', async () => {
    const a = await learner();
    const g = await active(a);
    const general = (await a<ChatInfo>('POST', '/chats', { topicId: null })).body;
    expect((await a<ChatInfo>('POST', '/chats', { topicId: null })).body.id).toBe(general.id);
    expect(await list(a)).toEqual([]);
    await say(a, 'Is water a liquid?', general.id);
    await a('POST', `/chats/${general.id}/notes`, { lines: [{ from: 'assistant', text: 'Left as it was.' }] });
    const log = (await a<ChatLog>('GET', `/chats/${general.id}`)).body;
    expect(log.title).toBe('Is water a liquid?');
    expect(log.messages.map((m) => m.from)).toEqual(['you', 'assistant', 'assistant']);
    expect(log.messages[1]!.basis!.steps.length).toBeGreaterThan(0);

    const topic = (await a<ChatInfo>('POST', '/chats', { topicId: g.topics[2]!.id })).body;
    expect((await a<ChatInfo>('POST', '/chats', { topicId: g.topics[2]!.id })).body.id).toBe(topic.id);
    // At the limit, opening a chat that exists deletes nothing.
    const [me] = await db.select({ userId: chats.userId }).from(chats).where(eq(chats.id, topic.id));
    const [{ n }] = (await db.select({ n: count() }).from(chats).where(eq(chats.userId, me!.userId))) as [{ n: number }];
    const extra = await db.insert(chats).values(Array.from({ length: 60 - n }, (_, i) => ({ userId: me!.userId, title: `Filler ${i}` }))).returning({ id: chats.id });
    await db.update(chats).set({ updatedAt: new Date('2026-01-01') }).where(eq(chats.id, topic.id));
    expect((await a<ChatInfo>('POST', '/chats', { topicId: g.topics[2]!.id })).body.id).toBe(topic.id);
    await db.delete(chats).where(inArray(chats.id, extra.map((x) => x.id)));
    await db.update(chats).set({ updatedAt: new Date() }).where(eq(chats.id, topic.id));
    sim.thoughts = [];
    await say(a, 'Is it hard?', topic.id);
    const told = sim.thoughts[0]![0]!.content;
    expect(told).toContain(`This chat is about topic 3, ${g.topics[2]!.title}`);
    expect(told).toContain('Is water a liquid?');
    expect((await list(a)).map((c) => c.id)).toEqual([topic.id, general.id]);

    const b = await learner();
    expect(await list(b)).toEqual([]);
    for (const [method, path, body] of [['GET', ''], ['DELETE', ''], ['POST', '/notes', { lines: [{ from: 'you', text: 'x' }] }]] as const) expect((await b(method, `/chats/${topic.id}${path}`, body)).status).toBe(404);
    expect((await say(b, 'Is water a liquid?', topic.id)).status).toBe(404);
    expect((await b('POST', '/chats', { topicId: g.topics[0]!.id })).status).toBe(404);

    expect((await a('DELETE', `/chats/${general.id}`)).status).toBe(200);
    expect((await a('GET', `/chats/${general.id}`)).status).toBe(404);
  });

  it('gives a new learner only the last two chats as context', async () => {
    const a = await learner();
    for (const q of ['Is the first one old?', 'Is the second one here?', 'Is the third one here?']) {
      const c = (await a<ChatInfo>('POST', '/chats', { topicId: null })).body;
      await say(a, q, c.id);
    }
    sim.thoughts = [];
    await say(a, 'Is it clear?');
    const told = sim.thoughts[0]![0]!.content;
    expect(told).toContain('Is the third one here?');
    expect(told).toContain('Is the second one here?');
    expect(told).not.toContain('Is the first one old?');
  });

  it('does not answer a question from an open quiz, and does once it is finished', async () => {
    const a = await learner();
    const g = await active(a);
    const c = (await a<Check>('POST', '/checks', { topicId: g.topics[0]!.id })).body;
    const spent = sim.thoughts.length;
    const r = (await say(a, `help: ${c.questions[0]!.question.toUpperCase()} which one is it`)).body;
    expect(r.reply).toContain('quiz you have open');
    expect(r.links[0]!.to).toContain(g.topics[0]!.id);
    expect(sim.thoughts.length).toBe(spent);
    expect((await say(a, 'What is a left join?')).body.reply).not.toContain('quiz you have open');
    expect(repeats('How do I join two tables?', 'Orders LEFT JOIN customers returns more rows than orders has. What does that tell you?')).toBe(false);
  });
});

describe('recall checks and results', () => {
  const answer = async (call: Call, t: TopicTest, right: boolean) => {
    const [row] = await db.select().from(tests).where(eq(tests.id, t.id));
    return (await call<TopicTest>('POST', `/tests/${t.id}/answers`, { answers: row!.questions.map((q) => ({ choice: right ? q.correct : (q.correct + 1) % 4, sure: 3 })) })).body;
  };
  it('asks three questions, keeps an open practice test, and never marks a topic as proven', async () => {
    const a = await learner();
    const g = await active(a);
    const topicIds = [g.topics[0]!.id];
    const practice = (await a<TopicTest>('POST', '/tests', { topicIds, perTopic: 3 })).body;
    const first = (await a<TopicTest>('POST', '/tests', { topicIds, perTopic: 3, recall: true })).body;
    expect([practice.recall, first.recall, first.questions.length, first.review]).toEqual([false, true, 3, null]);
    expect(first.questions.every((q) => !q.about && !('correct' in q))).toBe(true);
    // Asking again goes on with the open one, and costs nothing.
    sent.length = 0;
    expect((await a<TopicTest>('POST', '/tests', { topicIds, perTopic: 3, recall: true })).body.id).toBe(first.id);
    expect(sent).toHaveLength(0);
    expect((await a<{ items: TopicTest[] }>('GET', '/tests')).body.items.filter((t) => t.status === 'open')).toHaveLength(2);
    expect((await answer(a, first, true)).score).toBe(100);
    expect((await db.select().from(evidence).where(eq(evidence.attemptId, first.id))).every((e) => e.source === 'recall')).toBe(true);
    expect((await a<{ goal: Goal }>('GET', '/goal')).body.goal.topics[0]!.passed).toBe(false);
    for (const bad of [{ topicIds, perTopic: 5, recall: true }, { topicIds: g.topics.slice(0, 2).map((t) => t.id), perTopic: 3, recall: true }]) expect((await a('POST', '/tests', bad)).status).toBe(400);
  });
  it('compares the first and latest check, and finds what keeps going wrong', async () => {
    const a = await learner();
    expect((await a<LearningResults>('GET', '/learner/results')).body).toEqual({ topics: [], repeated: [] });
    const g = await active(a);
    const id = g.topics[0]!.id;
    await finish(a, id, () => false);
    expect((await a<LearningResults>('GET', '/learner/results')).body.repeated).toEqual([]);
    await finish(a, id, () => false);
    await finish(a, id, () => true);
    const t = (await a<TopicTest>('POST', '/tests', { topicIds: [id], perTopic: 3, recall: true })).body;
    await answer(a, t, true);
    const { topics, repeated } = (await a<LearningResults>('GET', '/learner/results')).body;
    expect(topics).toHaveLength(1);
    expect(topics[0]).toMatchObject({ topicId: id, checks: 3, recall: [{ score: 100, days: 0 }] });
    expect(topics[0]!.latest!).toBeGreaterThan(topics[0]!.first!);
    expect(repeated.length).toBeGreaterThan(0);
    expect(repeated[0]).toMatchObject({ times: 2, state: 'strong' });
    const b = await learner();
    expect((await b<LearningResults>('GET', '/learner/results')).body).toEqual({ topics: [], repeated: [] });
  }, 20_000);
});

describe('charts in lessons', () => {
  const explain = async (chart: object | null) => {
    const a = await learner();
    const g = await active(a);
    sim.chart = chart;
    const r = await a<Lesson>('POST', '/checks/explain', { topicId: g.topics[0]!.id, about: null, language: 'en-IN' });
    expect([r.status, Boolean(r.body.text)]).toEqual([200, true]);
    return r.body.chart;
  };
  const good = { helps: true, kind: 'bar', title: 'Rows', unit: 'rows', labels: ['A', 'B'], series: [{ name: 'Orders', values: [100, 300] }] };
  it('keeps figures that fit together', async () => expect(await explain(good)).toEqual({ kind: 'bar', title: 'Rows', unit: 'rows', labels: ['A', 'B'], series: [{ name: 'Orders', values: [100, 300] }] }));
  it.each([['no chart helps', { ...good, helps: false }], ['a value is missing', { ...good, series: [{ name: 'Orders', values: [100] }] }], ['a figure is not in the lesson', { ...good, series: [{ name: 'Orders', values: [100, 250] }] }], ['two labels are the same', { ...good, labels: ['A', 'A'] }], ['the call fails', null]])('leaves the chart out when %s', async (_, chart) => expect(await explain(chart)).toBeNull());
});

describe('what the Control Tower shows', () => {
  it('shows ordinary requests, and hides everything about a check', async () => {
    const a = await learner();
    const g = await active(a);
    await a('POST', '/checks', { topicId: g.topics[0]!.id });
    await ask(a, 'What is a vector?');
    const list = (await a<{ items: RunInfo[] }>('GET', '/runs')).body.items;
    const calls = (await Promise.all(list.map((r) => a<RunDetail>('GET', `/runs/${r.id}`)))).flatMap((r) => r.body.steps.flatMap((s) => s.calls.map((c) => ({ ...c, step: s.name }))));
    const check = calls.filter((c) => /questions|concepts/i.test(c.step));
    expect(check.length).toBeGreaterThanOrEqual(3);
    expect(check.every((c) => c.hidden && c.input === null && c.output === null && /^[0-9a-f]{7}$/.test(c.prompt!))).toBe(true);
    expect(calls.some((c) => c.step.startsWith('Think') && !c.hidden && c.input?.includes('vector') && c.output)).toBe(true);
    // Neither the answers nor the ideas are anywhere in what this learner can read.
    expect(JSON.stringify(calls)).not.toMatch(/Right 1|The first step decides/);
    const costs = (await a<RunCosts>('GET', '/runs/costs')).body.items;
    expect(costs.find((c) => c.kind === 'Write a topic check')).toMatchObject({ runs: 1 });
    expect((await (await learner())<RunCosts>('GET', '/runs/costs')).body.items).toEqual([]);
  });
});
