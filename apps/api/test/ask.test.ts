import { createHash } from 'node:crypto';
import type { INestApplication } from '@nestjs/common';
import type { AssistantReply, Goal, Me, Reminders, RunDetail, RunInfo, TopicTest } from '@doneloop/shared';
import { eq } from 'drizzle-orm';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { createApp } from '../src/app.ts';
import { honest } from '../src/assistant/agent.ts';
import { digits, problem, run, type Query, type Records } from '../src/assistant/records.ts';
import { direct } from '../src/assistant/understand.ts';
import { loadConfig } from '../src/config.ts';
import { DB, type Db } from '../src/db/db.ts';
import { authSessions, tests, users } from '../src/db/schema.ts';
import { SessionService } from '../src/session/session.ts';
import { SampleService } from '../src/sample/sample.ts';
import { account } from './account.ts';
import { simulator } from './simulator.ts';

const sim = simulator();
let app: INestApplication;
let base: string;
let db: Db;
const ORIGIN = 'http://localhost:55173';
beforeAll(async () => {
  app = await createApp({ ...loadConfig(), WEB_ORIGIN: ORIGIN, SARVAM_API_KEY: 'test-key' }, sim.fetch);
  await app.listen(0, '127.0.0.1');
  base = `${await app.getUrl()}/api/v1`;
  db = app.get<Db>(DB);
});
afterAll(() => app.close());
beforeEach(() => Object.assign(sim, { intent: null, steps: [], thoughts: [], disputed: [], delayMs: 0 }));

let visitors = 0;
function browser() {
  const jar = new Map<string, string>();
  const ip = `10.0.0.${++visitors}`;
  const call = async <T>(method: string, path: string, body?: unknown): Promise<{ status: number; body: T; code?: string }> => {
    const res = await fetch(base + path, { method, headers: { 'x-forwarded-for': ip, cookie: [...jar].map(([k, v]) => `${k}=${v}`).join('; '), origin: ORIGIN, ...(body ? { 'content-type': 'application/json' } : {}) }, body: body ? JSON.stringify(body) : undefined });
    for (const c of res.headers.getSetCookie()) {
      const [k, v] = c.split(';')[0]!.split('=');
      if (v) jar.set(k!, v);
      else jar.delete(k!);
    }
    const data = (await res.json()) as T & { error?: { code: string } };
    return { status: res.status, body: data, code: data.error?.code };
  };
  return { call, jar };
}
type Call = ReturnType<typeof browser>['call'];
const ask = (call: Call, message: string, more = {}) => call<AssistantReply>('POST', '/assistant', { message, page: '/', timezone: 'UTC', history: [], form: null, selected: [], ...more }).then((r) => r.body);
async function learner() {
  const { call, jar } = browser();
  const { cookie } = await account(base, ORIGIN);
  jar.set('dl_session', cookie.slice(cookie.indexOf('=') + 1));
  return call;
}
async function sample(who = 'asha') {
  const { call } = browser();
  expect((await call('POST', '/sample', { timezone: 'UTC', who })).status).toBe(200);
  return call;
}
const query = (q: Partial<Query>): Query => ({ table: 'study', title: 'Figures', where: [], group_by: null, measure: 'count', of: null, show: [], sort_by: null, descending: false, limit: null, ...q });

describe('accounts', () => {
  const password = 'quiet river lantern';
  it('keeps work made before accounts were needed, signs in from another browser, and changes the token', async () => {
    const a = browser();
    expect((await a.call<{ me: null }>('GET', '/me/current')).body.me).toBeNull();
    expect(a.jar.size).toBe(0);
    const [guest] = await db.insert(users).values({ displayName: 'Learner' }).returning();
    const token = 'an-older-session';
    await db.insert(authSessions).values({ userId: guest!.id, tokenHash: createHash('sha256').update(token).digest('hex'), expiresAt: new Date(Date.now() + 864e5) });
    a.jar.set('dl_session', token);
    expect((await a.call('GET', '/goal')).status).toBe(401);
    const made = await a.call<Me>('POST', '/auth/register', { email: ' Nila@Example.com ', password, displayName: 'Nila' });
    expect(made.body).toMatchObject({ id: guest!.id, email: 'nila@example.com', displayName: 'Nila' });
    expect(a.jar.get('dl_session')).not.toBe(token);
    const [row] = await db.select().from(users).where(eq(users.id, guest!.id));
    expect(row!.passwordHash).not.toContain(password);
    const b = browser();
    const wrong = await b.call('POST', '/auth/login', { email: 'nila@example.com', password: 'something else' });
    const unknown = await b.call('POST', '/auth/login', { email: 'nobody@example.com', password });
    expect([wrong.status, wrong.code, (wrong.body as { error: { message: string } }).error.message]).toEqual([unknown.status, unknown.code, (unknown.body as { error: { message: string } }).error.message]);
    expect((await b.call<Me>('POST', '/auth/login', { email: 'nila@example.com', password })).body.id).toBe(guest!.id);
    await b.call('POST', '/auth/logout');
    expect((await b.call('GET', '/goal')).status).toBe(401);
    expect((await a.call('GET', '/goal')).status).toBe(200);
  });
  it('refuses a taken email and weak passwords, and slows down guessing', async () => {
    const a = browser().call;
    expect((await a('POST', '/auth/register', { email: 'omar@example.com', password, displayName: 'Omar' })).status).toBe(200);
    const b = browser().call;
    expect((await b('POST', '/auth/register', { email: 'OMAR@example.com', password, displayName: 'R' })).code).toBe('EMAIL_TAKEN');
    for (const weak of ['password123', 'aaaaaaaaaaaa', '1234567890', 'short', 'newperson-1']) expect((await b('POST', '/auth/register', { email: 'newperson@example.com', password: weak, displayName: 'R' })).status).toBe(400);
    for (let i = 0; i < 8; i++) await b('POST', '/auth/login', { email: 'omar@example.com', password: 'wrong' });
    expect((await b('POST', '/auth/login', { email: 'omar@example.com', password })).code).toBe('RATE_LIMITED');
  }, 20_000);
});

it('makes sign-in accounts with data once, and never points reminders at them', async () => {
  const service = app.get(SampleService);
  expect(await service.accounts('a demo password')).toEqual(['asha@example.com', 'ravi@example.com', 'meera@example.com']);
  expect(await service.accounts('another password')).toEqual([]);
  const { call } = browser();
  expect((await call<Me>('POST', '/auth/login', { email: 'meera@example.com', password: 'a demo password' })).body).toMatchObject({ displayName: 'Meera', sample: false });
  const { goal } = (await call<{ goal: Goal }>('GET', '/goal')).body;
  expect(goal.topics.filter((t) => t.passed)).toHaveLength(3);
  expect(goal.sessions.filter((s) => s.day < goal.today && !s.done)).toEqual([]);
  expect((await call<Reminders>('GET', '/reminders')).body.email).toMatchObject({ address: null, on: false });
}, 20_000);

describe('queries over records', () => {
  const rows = [
    { day: '2026-12-01', topic: 'Joins', planned_minutes: 60, status: 'done' },
    { day: '2026-12-02', topic: 'Joins', planned_minutes: 30, status: 'missed' },
    { day: '2026-12-03', topic: 'Windows', planned_minutes: 90, status: 'done' },
  ];
  const all = { study: rows } as unknown as Records;
  it('filters, groups, sorts and formats without a model', () => {
    const done = [{ field: 'status', is: '=' as const, value: 'Done' }];
    expect(run(query({ measure: 'sum', of: 'planned_minutes', where: done }), all).rows).toEqual([['2 h 30 min']]);
    expect(run(query({ measure: 'sum', of: 'planned_minutes', group_by: 'topic', sort_by: 'planned_minutes', descending: true, limit: 1 }), all).rows).toEqual([['Joins', '1 h 30 min']]);
    expect(run(query({ measure: 'sum', of: 'planned_minutes', where: done, group_by: 'topic', sort_by: 'planned_minutes', descending: true, limit: 1 }), all).rows).toEqual([['Windows', '1 h 30 min']]);
    expect(run(query({ measure: 'list', show: ['topic'], where: [{ field: 'day', is: '>', value: '2026-12-01' }], sort_by: 'day', descending: true }), all).rows).toEqual([['Windows'], ['Joins']]);
    expect(run(query({ measure: 'average', of: 'planned_minutes', where: [{ field: 'topic', is: '=', value: 'None' }] }), all).rows).toEqual([['None']]);
  });
  it('explains what is wrong with a query', () => {
    expect(problem(query({ group_by: 'salary' }))).toContain('no field salary');
    expect(problem(query({ measure: 'sum', of: 'topic' }))).toContain('needs a number');
    expect(problem(query({ where: [{ field: 'day', is: '>', value: 'last week' }] }))).toContain('Dates look like');
    expect(problem(query({}))).toBeNull();
  });
  it('spots a made-up number, in Indian digits too', () => {
    expect(honest('आपने ३ घंटे पढ़ा', 'Total 3 h')).toBe(true);
    expect(honest('You studied 4 h', 'Total 3 h')).toBe(false);
    expect(digits('౧౨ and ௩')).toEqual(['12', '3']);
  });
});

describe('the reasoning loop', () => {
  it.each([['Open my progress', '/progress'], ['show me my schedule please', '/schedule'], ['मेरा प्रोग्रेस दिखाओ', '/progress'], ['mera schedule kholo', '/schedule'], ['Open Prove it.', '/prove'], ['open the control tower', '/control-tower'], ['control tower open karo', '/control-tower'], ['open practice test', '/practice-test'], ['open my plan', '/plan'], ['Documents ఓపెన్ చెయ్.', '/documents'], ['నా progress చూపించు', '/progress']])('asks before opening for "%s"', (text, to) => {
    expect(direct(text)).toMatchObject({ proposal: { kind: 'open', to } });
    expect(direct(text)!.reply).toMatch(/^Do you mean/);
  });
  it.each(['show me how joins work', 'open question about joins', 'what is my progress?', 'see you'])('leaves "%s" to the model', (text) => expect(direct(text)).toBeNull());

  it('looks up figures, reads them, then answers and shows them', async () => {
    const a = await sample();
    const r = await ask(a, 'How much have I studied?');
    expect(r.sources).toEqual(['records']);
    expect(r.tables[0]!.title).toBe('Time studied');
    expect(r.reply).toBe(`You have studied ${r.tables[0]!.rows[0]![0]}.`);
    const { goal } = (await a<{ goal: Goal }>('GET', '/goal')).body;
    const done = goal.sessions.filter((s) => s.done).reduce((n, s) => n + s.minutes, 0);
    expect(r.tables[0]!.rows[0]![0]).toBe([`${Math.floor(done / 60)} h`, done % 60 && `${done % 60} min`].filter(Boolean).join(' '));
    expect(r.tables[0]!.columns).toEqual(['Total studied minutes']);
    expect(r.steps).toEqual(['Looked up: Time studied']);
    expect(sim.thoughts).toHaveLength(2);
    expect(sim.thoughts[1]!.at(-1)!.content).toContain('<result>');
  });
  it('says what is next in the right order, even when the model asks for it backwards', async () => {
    const a = await sample();
    const { goal } = (await a<{ goal: Goal }>('GET', '/goal')).body;
    sim.steps = [{ tool: 'records', queries: [query({ table: 'what_next', title: 'Next', measure: 'list', show: ['order', 'action', 'topic', 'day'], sort_by: 'day', descending: true, limit: 3 })] }, { tool: 'finish', text: 'Here it is.' }];
    const { rows } = (await ask(a, 'What should I do next?')).tables[0]!;
    expect(rows.map((r) => r[0])).toEqual(['1', '2', '3']);
    const first = goal.sessions.filter((s) => !s.done && s.day >= goal.today).sort((x, y) => (x.day < y.day ? -1 : 1))[0]!;
    expect(goal.topics.find((t) => t.id === first.topicId)!.title).toBe(rows[0]![2]);
  });
  it('recovers from a query that cannot run, and rejects an invented number', async () => {
    const a = await sample();
    const good = query({ measure: 'count', title: 'Study blocks' });
    sim.steps = [{ tool: 'records', queries: [query({ group_by: 'salary' })] }, { tool: 'records', queries: [good] }, { tool: 'finish', text: 'You have 987654 blocks.' }, { tool: 'finish', text: 'You have 987654 blocks.' }];
    const r = await ask(a, 'How many blocks?');
    expect(sim.thoughts[1]!.at(-1)!.content).toContain('no field salary');
    expect(r.reply).toBe(`Study blocks: ${r.tables[0]!.rows[0]![0]}.`);
  });
  it('uses one result to decide the next step, and still only previews', async () => {
    const a = await sample();
    const { goal } = (await a<{ goal: Goal }>('GET', '/goal')).body;
    sim.steps = [{ tool: 'records', queries: [query({ table: 'weak_points', title: 'Weak points', measure: 'list' })] }, { tool: 'do', text: 'test me on topics 1 and 5' }];
    sim.intent = { action: 'check_topic', topics: [{ number: 1, hours: 0, remove: false }, { number: 5, hours: 0, remove: false }] };
    const r = await ask(a, 'Test me on what I am worst at');
    expect(r.proposal).toMatchObject({ kind: 'open', to: `/practice-test?topics=${goal.topics[0]!.id},${goal.topics[4]!.id}` });
    expect(r.tables[0]!.title).toBe('Weak points');
  });
  it('answers about the app from the guide, and about a subject from general knowledge when documents cannot', async () => {
    const call = await learner();
    expect(await ask(call, 'How do I take a practice test?')).toMatchObject({ sources: ['help'], proposal: null });
    expect(await ask(call, 'What is a join?')).toMatchObject({ sources: ['general'], steps: ['No documents to search'] });
  });
  it('does not accept figures or facts that were never looked up', async () => {
    const a = await sample();
    sim.steps = [{ tool: 'finish', text: 'You studied 240 minutes.', own_knowledge: true }];
    const r = await ask(a, 'How much have I studied?');
    expect(sim.thoughts[0]![0]!.content).not.toMatch(/\d+ min, (not )?done/);
    expect(sim.thoughts[1]!.at(-1)!.content).toContain('not looked anything up');
    expect(r.reply).not.toContain('240');
  });
  it('stops after five steps', async () => {
    const a = await sample();
    sim.steps = Array.from({ length: 9 }, () => ({ tool: 'guide' }));
    expect((await ask(a, 'What?')).reply).toContain('could not work that out');
    expect(sim.thoughts).toHaveLength(5);
  });
  it('shows what a sample learner understands, with a weak idea and where to begin', async () => {
    const a = await sample();
    const { items } = (await a<{ items: { name: string; state: string; misconception: string | null; startsAt: string | null }[] }>('GET', '/learner/concepts')).body;
    expect(items.length).toBeGreaterThan(8);
    expect(new Set(items.map((c) => c.state))).toEqual(new Set(['strong', 'weak']));
    expect(items.find((c) => c.name === 'Missing is not zero')).toMatchObject({ state: 'weak', misconception: expect.any(String) });
  });
  it("never shows another learner's figures", async () => {
    const [asha, ravi] = await Promise.all([sample(), sample('ravi')]);
    const plan = query({ table: 'plan', title: 'Plan', measure: 'list', show: ['days_in_a_row', 'studied', 'behind'] });
    const see = async (call: Call) => {
      sim.steps = [{ tool: 'records', queries: [plan] }, { tool: 'finish', text: 'Here it is.' }];
      return (await ask(call, 'x?')).tables[0]!.rows[0];
    };
    expect(await see(asha)).not.toEqual(await see(ravi));
    const call = await learner();
    sim.steps = [{ tool: 'records', queries: [plan] }, { tool: 'finish', text: 'Nothing yet.' }];
    expect((await ask(call, 'x?')).tables[0]!.rows).toEqual([]);
  });
});

describe('when the model gives nothing usable', () => {
  it('answers from the records instead of failing', async () => {
    const a = await sample();
    sim.stuck = 6;
    const r = await a('POST', '/assistant', { message: 'How did my last week go?', page: '/', timezone: 'UTC', history: [], form: null, selected: [] });
    sim.stuck = 0;
    expect(r.status).toBe(200);
    expect(r.body).toMatchObject({ sources: ['records'], proposal: null, links: [{ to: '/progress' }] });
    expect((r.body as AssistantReply).reply).toMatch(/Time studied so far: \d/);
    expect((r.body as AssistantReply).tables[1]!.rows.length).toBeGreaterThan(0);
  });
  it('still prepares what was asked for when only the thinking is stuck', async () => {
    const call = await learner();
    sim.stuck = 3;
    sim.intent = { action: 'fill_goal', title: 'Learn SQL for work', background: 'knows Excel', daily_minutes: 60, deadline_in_days: 40 };
    expect((await ask(call, 'I want to learn SQL')).proposal).toMatchObject({ kind: 'goal' });
  });
});

describe('bad input and misuse', () => {
  it.each([
    ['PATCH', '/me', { displayName: 'a\0b' }],
    ['POST', '/documents/folders', { name: 'x\0' }],
    ['POST', '/assistant', { message: 'hi \0 there', page: '/', timezone: 'UTC', history: [], form: null, selected: [] }],
    ['POST', '/goals', { title: 'Learn SQL for work', background: '', dailyMinutes: 60, studyDays: [1], deadline: '2027-02-31', timezone: 'UTC' }],
  ])('refuses %s %s with text or dates that cannot be saved', async (method, path, body) => {
    const call = await learner();
    expect(await call(method, path, body)).toMatchObject({ status: 400, code: 'VALIDATION_FAILED' });
  });
  it('gives no page for a number no document has', async () => {
    const call = await learner();
    expect((await call('GET', '/documents/00000000-0000-4000-8000-000000000000/pages/99999999999999')).status).toBe(404);
  });
  it('builds one plan when the button is pressed many times', async () => {
    const call = await learner();
    sim.delayMs = 40;
    const goal = { title: 'Learn SQL for work', background: '', dailyMinutes: 120, studyDays: [1, 2, 3, 4, 5, 6], deadline: new Date(Date.now() + 60 * 864e5).toISOString().slice(0, 10), timezone: 'UTC' };
    const all = await Promise.all([1, 2, 3].map(() => call('POST', '/goals', goal)));
    expect(all.map((r) => r.status).sort()).toEqual([201, 409, 409]);
    expect((await call('POST', '/goals', goal)).status).toBe(201);
  });
  it('limits how many samples one address can open', async () => {
    const from = () => fetch(`${base}/sample`, { method: 'POST', headers: { 'x-forwarded-for': '10.9.9.9', origin: ORIGIN, 'content-type': 'application/json' }, body: JSON.stringify({ timezone: 'Nowhere/Else' }) });
    expect((await from()).status).toBe(400);
    const { visitors: seen } = app.get(SessionService) as unknown as { visitors: Map<string, { n: number; until: number }> };
    seen.set('10.9.9.9', { n: 100, until: Date.now() + 60_000 });
    const res = await fetch(`${base}/sample`, { method: 'POST', headers: { 'x-forwarded-for': '10.9.9.9', origin: ORIGIN, 'content-type': 'application/json' }, body: JSON.stringify({ timezone: 'UTC' }) });
    expect(res.status).toBe(429);
  });
  it('opens a sample without an account, and closing it leaves nobody signed in', async () => {
    const { call, jar } = browser();
    expect((await call('POST', '/sample', { timezone: 'UTC' })).status).toBe(200);
    expect((await call<Me>('GET', '/me')).body).toMatchObject({ sample: true });
    expect((await call('DELETE', '/sample')).body).toEqual({ me: null });
    expect(jar.size).toBe(0);
    expect((await call('GET', '/goal')).status).toBe(401);
  });
  it('sends a security policy with every reply', async () => {
    const h = (await fetch(`${base}/me/current`)).headers;
    expect(h.get('content-security-policy')).toContain("default-src 'self'");
    expect(h.get('permissions-policy')).toContain('microphone=(self)');
  });
});

describe('control tower', () => {
  const runs = async (call: Call) => (await call<{ items: RunInfo[] }>('GET', '/runs')).body.items;
  it('records one run with nested steps and the calls each step made', async () => {
    const a = await sample();
    const r = await ask(a, 'What does a join do?');
    const run = (await a<RunDetail>('GET', `/runs/${r.runId}`)).body;
    expect(run).toMatchObject({ kind: 'Assistant', about: 'What does a join do?', status: 'succeeded', fault: null });
    const outer = run.steps.find((s) => s.name === 'Search your documents')!;
    expect(run.steps.filter((s) => s.parentId === outer.id).map((s) => s.name)).toEqual(expect.arrayContaining(['Search by meaning', 'Search by words', 'Write and check the answer']));
    expect(run.steps.flatMap((s) => s.calls)).toHaveLength(run.calls);
    expect((await runs(a)).filter((x) => x.kind !== 'Assistant')).toEqual([]);
    const b = await sample();
    expect((await b('GET', `/runs/${r.runId}`)).status).toBe(404);
    expect((await a<{ run: null }>('GET', '/runs/live')).body.run).toBeNull();
  });
  it.each([['outage', 'transient', 'How much have I studied?'], ['nonsense', 'validation', 'How much have I studied?'], ['search', 'permanent', 'What does a join do?']])('recovers from "%s", once, for one learner', async (fault, errorClass, question) => {
    const [a, b] = await Promise.all([sample(), sample()]);
    await a('POST', '/runs/fault', { fault });
    const [mine, other] = await Promise.all([ask(a, question), ask(b, question)]);
    expect(mine.reply.length).toBeGreaterThan(5);
    const run = (await a<RunDetail>('GET', `/runs/${mine.runId}`)).body;
    expect(run).toMatchObject({ status: 'succeeded', fault, problems: 1 });
    expect(run.steps.flatMap((s) => s.calls).filter((c) => !c.ok).map((c) => c.errorClass)).toEqual([errorClass]);
    expect((await b<RunDetail>('GET', `/runs/${other.runId}`)).body).toMatchObject({ fault: null, problems: 0 });
    await ask(a, question);
    expect((await runs(a))[0]).toMatchObject({ fault: null, problems: 0 });
  });
});

describe('practice tests', () => {
  it('covers several topics, hides the key, scores by code and proves nothing', async () => {
    const a = await sample('ravi');
    const before = (await a<{ goal: Goal }>('GET', '/goal')).body.goal;
    const topicIds = before.topics.slice(3, 5).map((t) => t.id);
    const t = (await a<TopicTest>('POST', '/tests', { topicIds, perTopic: 3 })).body;
    expect(t.questions.map((q) => q.topicId)).toEqual([topicIds[0], topicIds[0], topicIds[0], topicIds[1], topicIds[1], topicIds[1]]);
    expect(JSON.stringify(t)).not.toContain('"correct"');
    expect((await a('POST', `/tests/${t.id}/answers`, { answers: [{ choice: 0, sure: 2 }] })).status).toBe(400);
    const [row] = await db.select().from(tests).where(eq(tests.id, t.id));
    const answers = row!.questions.map((q, i) => ({ choice: i < 3 ? q.correct : (q.correct + 1) % 4, sure: 2 }));
    const b = await sample();
    expect((await b('POST', `/tests/${t.id}/answers`, { answers })).status).toBe(404);
    const done = (await a<TopicTest>('POST', `/tests/${t.id}/answers`, { answers })).body;
    expect(done).toMatchObject({ status: 'finished', score: 50 });
    expect((await a('POST', `/tests/${t.id}/answers`, { answers })).status).toBe(409);
    const after = (await a<{ goal: Goal }>('GET', '/goal')).body.goal;
    expect(after.topics.map((x) => [x.best, x.passed])).toEqual(before.topics.map((x) => [x.best, x.passed]));
    expect((await b('POST', '/tests', { topicIds, perTopic: 3 })).status).toBe(404);
  });
});
