import { createHash } from 'node:crypto';
import type { INestApplication } from '@nestjs/common';
import type { AssistantReply, ClassReport, Goal, Me, MyInstitute, Person, Reminders, RunDetail, RunInfo, TopicTest } from '@doneloop/shared';
import { and, eq, isNotNull } from 'drizzle-orm';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { createApp } from '../src/app.ts';
import { aboutFile, honest } from '../src/assistant/agent.ts';
import { StaffAssistant } from '../src/assistant/staff.ts';
import { digits } from '../src/assistant/records.ts';
import { WaitService } from '../src/assistant/waits.ts';
import { direct, propose, spanEnd, type Intent } from '../src/assistant/understand.ts';
import { loadConfig } from '../src/config.ts';
import { DB, type Db } from '../src/db/db.ts';
import { contacts, authSessions, institutes, tests, users } from '../src/db/schema.ts';
import { InstituteService } from '../src/institutes/institutes.ts';
import { SessionService } from '../src/session/session.ts';
import { SampleService } from '../src/sample/sample.ts';
import { account } from './account.ts';
import { simulator } from './simulator.ts';

const sim = simulator();
let app: INestApplication;
let base: string;
let db: Db;
const ORIGIN = 'http://localhost:55173';
const DEMO = 'a demo password';
let made: string[];
beforeAll(async () => {
  app = await createApp({ ...loadConfig(), WEB_ORIGIN: ORIGIN, SARVAM_API_KEY: 'test-key', DEMO_PASSWORD: DEMO }, sim.fetch);
  made = await app.get(SampleService).accounts(DEMO);
  await app.listen(0, '127.0.0.1');
  base = `${await app.getUrl()}/api/v1`;
  db = app.get<Db>(DB);
});
afterAll(() => app.close());
beforeEach(() => Object.assign(sim, { intent: null, reads: () => 0.98, chatDown: false, steps: [], thoughts: [], efforts: [], disputed: [], delayMs: 0 }));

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
  expect((await call<Me>('POST', '/auth/login', { email: `${who}@example.com`, password: DEMO })).body.sample).toBe(true);
  return call;
}
const query = (sql: string, title = 'Figures', chart: 'bar' | 'line' | null = null) => ({ title, sql, chart });
const look = (...sql: string[]) => ({ tool: 'records', queries: sql.map((q) => query(q)) });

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
  expect(made).toEqual(['asha@example.com', 'ravi@example.com', 'meera@example.com', 'teacher@example.com']);
  expect(await app.get(SampleService).accounts('another password')).toEqual([]);
  const { call } = browser();
  expect((await call('POST', '/auth/login', { email: 'meera@example.com', password: 'another password' })).status).toBe(401);
  // Each visitor gets a copy of their own, and the account itself stays as it was made.
  const { body: me } = await call<Me>('POST', '/auth/login', { email: 'meera@example.com', password: DEMO });
  expect(me).toMatchObject({ displayName: 'Meera', sample: true, email: null });
  const other = browser();
  expect((await other.call<Me>('POST', '/auth/login', { email: 'meera@example.com', password: DEMO })).body.id).not.toBe(me.id);
  const { goal } = (await call<{ goal: Goal }>('GET', '/goal')).body;
  expect(goal.topics.filter((t) => t.passed)).toHaveLength(3);
  expect(goal.sessions.filter((s) => s.day < goal.today && !s.done)).toEqual([]);
  const [account] = await db.select().from(users).where(eq(users.email, 'meera@example.com'));
  expect(account!.id).not.toBe(me.id);
  expect(await db.select().from(contacts).where(eq(contacts.userId, account!.id))).toEqual([]);
}, 20_000);

describe('queries over records', () => {
  it('spots a made-up number, in Indian digits too', () => {
    expect(honest('आपने ३ घंटे पढ़ा', 'Total 3 h')).toBe(true);
    expect(honest('You studied 4 h', 'Total 3 h')).toBe(false);
    expect(digits('౧౨ and ௩')).toEqual(['12', '3']);
  });
});

describe('the reasoning loop', () => {
  it.each([['Open my progress', '/progress'], ['show me my schedule please', '/schedule'], ['open test tubes', '/progress?show=tubes'], ['मेरा प्रोग्रेस दिखाओ', '/progress'], ['mera schedule kholo', '/schedule'], ['Open Prove it.', '/prove'], ['open the trace panel', '/trace-panel'], ['trace panel open karo', '/trace-panel'], ['open the control tower', '/trace-panel'], ['open practice test', '/practice-test'], ['open my plan', '/plan'], ['Documents ఓపెన్ చెయ్.', '/documents'], ['నా progress చూపించు', '/progress']])('asks before opening for "%s"', (text, to) => {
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
    expect(r.tables[0]!.columns).toEqual(['Total studied']);
    expect(r.steps).toEqual(['Looked up: Time studied']);
    expect(sim.thoughts).toHaveLength(2);
    expect(sim.thoughts[1]!.at(-1)!.content).toContain('<result>');
  });
  it('says what is next in the right order', async () => {
    const a = await sample();
    const { goal } = (await a<{ goal: Goal }>('GET', '/goal')).body;
    sim.steps = [look('SELECT step, action, topic, day FROM what_next ORDER BY step LIMIT 3'), { tool: 'finish', text: 'Here it is.' }];
    const { rows, title } = (await ask(a, 'What should I do next?')).tables[0]!;
    expect(rows.map((r) => r[0])).toEqual(['1', '2', '3']);
    expect(title).toMatch(/^Figures \(3 of \d+\)$/);
    const first = goal.sessions.filter((s) => !s.done && s.day >= goal.today).sort((x, y) => (x.day < y.day ? -1 : 1))[0]!;
    expect(goal.topics.find((t) => t.id === first.topicId)!.title).toBe(rows[0]![2]);
  });
  it('recovers from a query that cannot run, and rejects an invented number', async () => {
    const a = await sample();
    const made = { tool: 'finish', text: 'You have 987654 blocks.' };
    sim.steps = [look('SELECT salary FROM study'), { tool: 'records', queries: [query('SELECT COUNT(*) AS number_of_blocks FROM study', 'Study blocks')] }, made, made, made];
    const r = await ask(a, 'How many blocks?');
    expect(sim.thoughts[1]!.at(-1)!.content).toContain('no such column: salary');
    expect(sim.thoughts[3]!.at(-1)!.content).toContain('987654, which is in no result');
    expect(r.reply).toBe(`Here is what I found.\n\n- Study blocks: **${r.tables[0]!.rows[0]![0]}**`);
  });
  it('sends back a line that gives a figure to the wrong name, and leaves it out when it stays wrong', async () => {
    const a = await sample();
    sim.reads = (line) => (line.includes('Statistics') ? 0.03 : 0.98);
    const wrong = { tool: 'finish', text: '- **SQL basics** is topic 1.\n- **Statistics** is topic 1.' };
    sim.steps = [look('SELECT topic, number FROM topics ORDER BY number'), wrong, wrong];
    const r = await ask(a, 'Which topics do I have?');
    expect(sim.thoughts[2]!.at(-1)!.content).toContain('do not match the records');
    expect(sim.thoughts[2]!.at(-1)!.content).not.toContain('SQL basics** is');
    expect(r.reply).toBe('- **SQL basics** is topic 1.');
    sim.reads = () => 0.98;
  });
  it('checks that what is called the highest or lowest really is, and never shows raw field names', async () => {
    const a = await sample();
    sim.reads = (line) => (line.includes('the right record') && line.includes('Statistics') ? 0.03 : 0.98);
    const said = (topic: string) => ({ tool: 'finish', text: `${topic} has the lowest number, 1. That is its done_week.` });
    sim.steps = [look('SELECT topic, number FROM topics ORDER BY number'), said('Statistics'), said('SQL basics')];
    const r = await ask(a, 'Which topic is first?');
    expect(sim.thoughts[2]!.at(-1)!.content).toContain('compare all rows');
    expect(r.reply).toBe('SQL basics has the lowest number, 1. That is its done week.');
  });
  it('gives advice only when it was asked for', async () => {
    const a = await sample();
    const said = { tool: 'finish', text: 'Here it is.\n\n**Next:** Study more.' };
    sim.steps = [look('SELECT topic FROM topics'), said];
    expect((await ask(a, 'List my topics')).reply).toBe('Here it is.');
    sim.steps = [look('SELECT topic FROM topics'), said];
    expect((await ask(a, 'Give me a report on my topics')).reply).toContain('Study more.');
  });
  it('draws a chart from the rows, and asks for one that is missing', async () => {
    const a = await sample();
    const weeks = 'SELECT done_week, SUM(studied_minutes) AS studied_minutes FROM study WHERE done_week IS NOT NULL GROUP BY done_week ORDER BY done_week';
    sim.steps = [look('SELECT SUM(studied_minutes) AS studied_minutes FROM study'), { tool: 'finish', text: 'Done.' }, { tool: 'records', queries: [query(weeks, 'Each week', 'line')] }, { tool: 'finish', text: 'Here is the chart.' }];
    const r = await ask(a, 'Chart my study by week');
    expect(sim.thoughts[2]!.at(-1)!.content).toContain('asked for a chart');
    expect(r.chart).toMatchObject({ kind: 'line', title: 'Each week', unit: 'hours', series: [{ name: 'Studied' }] });
    expect(r.chart!.labels).toHaveLength(r.chart!.series[0]!.values.length);
    // Nobody asked for a picture of three rows.
    sim.steps = [{ tool: 'records', queries: [query('SELECT topic, number FROM topics ORDER BY number LIMIT 3', 'Topics', 'bar')] }, { tool: 'finish', text: 'Here.' }];
    expect((await ask(a, 'Which topics come first?')).chart).toBeNull();
  });
  it('uses one result to decide the next step, and still only previews', async () => {
    const a = await sample();
    const { goal } = (await a<{ goal: Goal }>('GET', '/goal')).body;
    sim.steps = [{ tool: 'records', queries: [query('SELECT topic, idea, why FROM weak_points', 'Weak points')] }, { tool: 'do', text: 'test me on topics 1 and 5' }];
    sim.intent = { action: 'check_topic', topics: [{ number: 1, hours: 0, remove: false }, { number: 5, hours: 0, remove: false }] };
    const r = await ask(a, 'Test me on what I am worst at');
    expect(r.proposal).toMatchObject({ kind: 'open', to: `/practice-test?topics=${goal.topics[0]!.id},${goal.topics[4]!.id}` });
    expect(r.tables[0]!.title).toBe('Weak points');
  });
  it('answers about the app from the guide, and about a subject from general knowledge when documents cannot', async () => {
    const call = await learner();
    expect(await ask(call, 'How do I take a practice test?')).toMatchObject({ sources: ['help'], proposal: null });
    expect(await ask(call, 'What is a join?')).toMatchObject({ sources: ['general'], steps: ['No document chosen'] });
  });
  it('does not accept figures or facts that were never looked up', async () => {
    const a = await sample();
    sim.steps = [{ tool: 'finish', text: 'You studied 240 minutes.', own_knowledge: true }];
    const r = await ask(a, 'How much have I studied?');
    expect(sim.thoughts[0]![0]!.content).not.toMatch(/\d+ min, (not )?done/);
    expect(sim.thoughts[1]!.at(-1)!.content).toContain('not looked anything up');
    expect(r.reply).not.toContain('240');
  });
  it('looks a question up again when it was asked in an earlier chat, so that the answer keeps its source', async () => {
    const a = await sample();
    const said = 'Why should a list not be a class attribute?';
    const chat = async () => (await a<{ id: string }>('POST', '/chats', { topicId: null })).body.id;
    const tell = { tool: 'finish', text: 'Every object would share the same list.' };
    sim.steps = [tell];
    expect((await ask(a, said, { chatId: await chat() })).steps).toEqual([]);
    sim.steps = [tell, { tool: 'documents', text: said }, tell];
    const r = await ask(a, said, { chatId: await chat() });
    expect(sim.thoughts.at(-2)!.at(-1)!.content).toContain('not looked anything up');
    expect(r.steps.length).toBeGreaterThan(0);
  });
  it('thinks as far, and answers in the way, that was chosen in the chat', async () => {
    const a = await sample();
    const many = () => Array.from({ length: 12 }, () => ({ tool: 'guide' as const }));
    for (const [think, steps, effort] of [['quick', 3, 'none'], ['deep', 10, 'medium']] as const) {
      Object.assign(sim, { steps: many(), thoughts: [], efforts: [] });
      const r = await ask(a, 'What?', { style: { think, answer: 'short' } });
      expect(sim.thoughts).toHaveLength(steps);
      expect(new Set(sim.efforts)).toEqual(new Set([effort]));
      expect(sim.thoughts[0]![0]!.content).toContain('Answer in one sentence');
      expect(r.steps[0]).toContain(think === 'quick' ? 'Quick thinking' : 'Deep thinking');
    }
    // Read aloud, an answer stays short whatever was chosen.
    Object.assign(sim, { steps: [], thoughts: [] });
    await ask(a, 'What is a join?', { voice: true, style: { think: 'normal', answer: 'detailed' } });
    expect(sim.thoughts[0]![0]!.content).not.toContain('They chose how to be answered');
    expect((await a('POST', '/assistant', { message: 'Hi', page: '/', timezone: 'UTC', history: [], form: null, selected: [], style: { think: 'cyber', answer: 'short' } })).status).toBe(400);
  });
  it('runs a query that the model put in the field for text', async () => {
    const a = await sample();
    sim.steps = [{ tool: 'records', queries: [], text: 'SELECT topic, number FROM topics ORDER BY number LIMIT 3' }, { tool: 'finish', text: 'Here they are.' }];
    expect((await ask(a, 'Which topics come first?')).tables[0]!.rows).toHaveLength(3);
  });
  it('takes a general answer on the last step instead of giving up', async () => {
    const a = await sample();
    sim.steps = [{ tool: 'guide' }, { tool: 'guide' }, { tool: 'finish', text: 'A join puts rows of two tables together.', own_knowledge: true }];
    expect((await ask(a, 'What is a join?', { style: { think: 'quick', answer: 'normal' } })).reply).toContain('puts rows');
  });
  it('keeps the None of Python in an answer about a subject', async () => {
    const a = await sample();
    sim.steps = [{ tool: 'finish', text: 'Set the default to None in the method.', own_knowledge: true }, { tool: 'finish', text: 'Set the default to None in the method.', own_knowledge: true }];
    expect((await ask(a, 'What default should a list have?')).reply).toContain('to None in');
  });
  it('checks figures at every level', async () => {
    const a = await sample();
    sim.steps = [{ tool: 'finish', text: 'You studied 987654 minutes.', own_knowledge: true }];
    expect((await ask(a, 'How much have I studied?', { style: { think: 'quick', answer: 'detailed' } })).reply).not.toContain('987654');
  });
  it('stops after six steps', async () => {
    const a = await sample();
    sim.steps = Array.from({ length: 9 }, () => ({ tool: 'guide' }));
    expect((await ask(a, 'What?')).reply).toContain('could not work that out');
    expect(sim.thoughts).toHaveLength(6);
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
    const plan = query('SELECT days_in_a_row, studied, behind, total_studied FROM my_plan', 'Plan');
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

describe('asking back', () => {
  const people = async (call: Call) => (await call<{ items: { kind: string; id: string; name: string; note: string }[] }>('GET', '/assistant/things')).body.items;
  const teacher = async () => {
    const { call } = browser();
    await call('POST', '/auth/login', { email: 'teacher@example.com', password: DEMO });
    return call;
  };
  /** Two students who share a first name. */
  const twins = async (call: Call) => {
    const { items } = (await call<{ items: Person[] }>('GET', '/institute/people')).body;
    const [one, two] = items.filter((p) => p.role === 'learner');
    await db.update(users).set({ displayName: 'Kiran Rao' }).where(eq(users.id, one!.id));
    await db.update(users).set({ displayName: 'Kiran Shah' }).where(eq(users.id, two!.id));
    return [one!.id, two!.id] as const;
  };
  const about = { tool: 'finish', text: 'Here they are.' };
  it('stops when two people fit, goes on with the one that is picked, and only once', async () => {
    const t = await teacher();
    const [, two] = await twins(t);
    const q = await ask(t, 'How is Kiran doing?');
    expect(q).toMatchObject({ reply: 'Which Kiran do you mean?', tables: [], ask: { choices: [expect.stringMatching(/^Kiran Rao/), expect.stringMatching(/^Kiran Shah/)] } });
    // No AI was needed to notice it.
    expect(sim.thoughts).toHaveLength(0);
    // Someone else cannot go on with it, and does not use it up.
    const other = await teacher();
    sim.steps = [about];
    expect((await ask(other, 'Kiran Shah', { resume: q.ask!.id })).steps).not.toContain('You said: Kiran Shah');
    sim.thoughts = [];
    sim.steps = [look(`SELECT student, course FROM students WHERE student_id = '${two.slice(0, 8)}'`), about];
    const picked = q.ask!.choices[1]!;
    const r = await ask(t, picked, { resume: q.ask!.id });
    expect(r.steps[0]).toBe(`You said: ${picked}`);
    expect(new Set(r.tables[0]!.rows.map((x) => x[0]))).toEqual(new Set(['Kiran Shah']));
    // The question that was asked at first is still what is being answered.
    expect(sim.thoughts[0]!.some((m) => m.content.startsWith('How is Kiran doing?'))).toBe(true);
    expect(sim.thoughts[0]!.at(-1)!.content).toContain(`student_id = '${two.slice(0, 8)}'`);
    sim.steps = [about];
    expect((await ask(t, picked, { resume: q.ask!.id })).steps).not.toContain(`You said: ${picked}`);
  }, 20_000);
  it('lets two chats wait at the same time, and only the last few', async () => {
    const t = await teacher();
    await twins(t);
    const [first, second] = [(await ask(t, 'How is Kiran doing?')).ask!, (await ask(t, 'What is Kiran weak in?')).ask!];
    sim.steps = [about];
    expect((await ask(t, first.choices[0]!, { resume: first.id })).steps[0]).toMatch(/^You said: Kiran Rao/);
    // Nothing of the two is mixed up, and the question is one message that names who was meant.
    const said = sim.thoughts[0]!;
    expect(said).toHaveLength(2);
    expect(said[1]!.content).toMatch(/^How is Kiran doing\?[\s\S]*By "Kiran" they mean Kiran Rao/);
    for (let i = 0; i < 5; i++) await ask(t, 'How is Kiran doing?');
    sim.steps = [about];
    expect((await ask(t, second.choices[0]!, { resume: second.id })).steps.join()).not.toMatch(/^You said/);
  }, 20_000);
  it('keeps the question open when the answer could not be worked out', async () => {
    const t = await teacher();
    await twins(t);
    const me = (await t<Me>('GET', '/me')).body.id;
    const { id } = (await ask(t, 'How is Kiran doing?')).ask!;
    const waits = app.get(WaitService);
    expect(await waits.take(crypto.randomUUID(), id)).toBeNull();
    const taken = await waits.take(me, id);
    expect(await waits.take(me, id)).toBeNull();
    await taken!.back();
    sim.steps = [about];
    expect((await ask(t, taken!.choices[0]!, { resume: id })).steps[0]).toMatch(/^You said: Kiran Rao/);
  }, 20_000);
  it('needs no question when they point with "@", or when the page settles it', async () => {
    const t = await teacher();
    const [one] = await twins(t);
    sim.steps = [about];
    const r = await ask(t, 'How is @Kiran Rao doing?', { refs: [{ kind: 'student', id: one }] });
    expect(r.ask ?? null).toBeNull();
    expect(sim.thoughts[0]!.at(-1)!.content).toContain(`student_id = '${one.slice(0, 8)}'`);
    // An id of another institute gives nothing.
    const b = await teacher();
    const [theirs] = (await people(b)).filter((p) => p.kind === 'student');
    sim.thoughts = [];
    sim.steps = [about];
    await ask(t, 'How is this one doing?', { refs: [{ kind: 'student', id: theirs!.id }] });
    expect(JSON.stringify(sim.thoughts)).not.toContain(theirs!.id.slice(0, 8));
  }, 20_000);
  it('knows what is open, and does not let a question about it leave it out', async () => {
    const t = await teacher();
    const [group] = (await people(t)).filter((p) => p.kind === 'group');
    sim.steps = [look("SELECT COUNT(DISTINCT student_id) AS n FROM students WHERE status = 'needs help'"), look(`SELECT COUNT(DISTINCT student_id) AS n FROM students WHERE group_name = '${group!.name}'`), about];
    await ask(t, 'How many of these need help?', { page: `/students?group=${group!.id}` });
    expect(sim.thoughts[0]!.at(-1)!.content).toContain(`showing the group "${group!.name}"`);
    expect(sim.thoughts[1]!.at(-1)!.content).toContain('leaves out what the question is about');
    sim.thoughts = [];
    const b = await teacher();
    sim.steps = [about];
    await ask(b, 'How many are here?', { page: `/students?group=${group!.id}` });
    expect(sim.thoughts[0]!.at(-1)!.content).not.toContain(group!.id);
    expect(sim.thoughts[0]!.at(-1)!.content).not.toContain('showing the group');
  }, 20_000);
  it('asks instead of guessing when nothing says who is meant', async () => {
    const t = await teacher();
    sim.steps = [look('SELECT course FROM courses'), { tool: 'ask', text: 'Who do you mean?', choices: ['The best student', 'The newest student'] }];
    const r = await ask(t, 'how is she doing?');
    expect(sim.thoughts[1]!.at(-1)!.content).toContain('do not guess');
    expect(r).toMatchObject({ reply: 'Who do you mean?', ask: { choices: ['The best student', 'The newest student'] } });
    // It asks once. After that it says what it took the question to mean.
    sim.steps = [{ tool: 'ask', text: 'Really?', choices: [] }, { tool: 'finish', text: 'I took it to be the best student.' }];
    expect((await ask(t, 'The best student', { resume: r.ask!.id })).reply).toBe('I took it to be the best student.');
  }, 20_000);
  it('offers only what the account may see', async () => {
    const [a, b] = await Promise.all([teacher(), teacher()]);
    const [mine, theirs] = await Promise.all([people(a), people(b)]);
    expect(new Set(mine.map((t) => t.kind))).toEqual(new Set(['student', 'group', 'course']));
    expect(mine.some((t) => theirs.some((x) => x.id === t.id))).toBe(false);
    expect(new Set((await people(await sample())).map((t) => t.kind))).toEqual(new Set(['topic', 'document']));
  }, 20_000);
});

describe('when the model gives nothing usable', () => {
  it('answers from the records instead of failing', async () => {
    const a = await sample();
    sim.stuck = 6;
    const r = await a('POST', '/assistant', { message: 'How did my last week go?', page: '/', timezone: 'UTC', history: [], form: null, selected: [] });
    sim.stuck = 0;
    expect(r.status).toBe(200);
    expect(r.body).toMatchObject({ sources: ['records'], proposal: null, links: [{ to: '/progress' }] });
    expect((r.body as AssistantReply).reply).toMatch(/Time studied so far: \*\*\d/);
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
    const { visitors: seen } = app.get(SessionService) as unknown as { visitors: Map<string, { n: number; until: number }> };
    seen.set('10.9.9.9', { n: 100, until: Date.now() + 60_000 });
    const res = await fetch(`${base}/auth/login`, { method: 'POST', headers: { 'x-forwarded-for': '10.9.9.9', origin: ORIGIN, 'content-type': 'application/json' }, body: JSON.stringify({ email: 'asha@example.com', password: DEMO }) });
    expect(res.status).toBe(429);
  });
  it('opens a sample only with its password, and closing it leaves nobody signed in', async () => {
    const { call, jar } = browser();
    expect((await call('POST', '/sample', { timezone: 'UTC' })).status).toBe(404);
    await call('POST', '/auth/login', { email: 'asha@example.com', password: DEMO });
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

describe('the demo teacher', () => {
  const teach = async () => {
    const { call, jar } = browser();
    const { body } = await call<Me>('POST', '/auth/login', { email: 'teacher@example.com', password: DEMO });
    return { call, jar, me: body };
  };
  it('gives every visitor a class of their own, which nobody real can enter and no list shows', async () => {
    const [a, b] = [await teach(), await teach()];
    expect(a.me).toMatchObject({ role: 'admin', sample: true, email: null, institute: { name: 'Lotus Public School', sample: true } });
    expect(b.me.institute!.id).not.toBe(a.me.institute!.id);
    const people = (await a.call<{ items: Person[] }>('GET', '/institute/people')).body.items.filter((p) => p.role === 'learner');
    expect(people).toHaveLength(24);
    expect((await a.call<{ items: ClassReport[] }>('GET', '/institute/class')).body.items.flatMap((r) => r.students).length).toBeGreaterThan(20);
    // Nothing here can become a way to make accounts, or to take someone's email.
    const nila = { name: 'Nila', email: 'nobody.has.this@example.com' };
    expect((await a.call('POST', '/institute/people', nila)).code).toBe('SAMPLE');
    expect((await a.call('POST', '/institute/people/list', { people: [nila] })).code).toBe('SAMPLE');
    expect((await a.call('POST', `/institute/people/${people[0]!.id}/password`)).code).toBe('SAMPLE');
    expect(await db.select().from(users).where(eq(users.email, nila.email))).toEqual([]);
    const { joinToken } = (await a.call<MyInstitute>('GET', '/institute')).body;
    expect((await (await learner())('POST', `/join/${joinToken}`)).status).toBe(404);
    // One visitor's change is not seen by the next one.
    expect((await a.call('DELETE', `/institute/people/${people[0]!.id}`)).status).toBe(200);
    expect((await b.call<{ items: Person[] }>('GET', '/institute/people')).body.items).toHaveLength(25);
    expect((await b.call('DELETE', `/institute/people/${people[1]!.id}`)).status).toBe(404);
    const platform = await app.get(InstituteService).platform();
    expect(platform.institutes).toEqual([]);
    expect(JSON.stringify(await app.get(StaffAssistant).platform())).not.toContain('Lotus');
    const accounts = await db.select().from(users).where(and(eq(users.sample, false), isNotNull(users.email)));
    // The four demo accounts are not people.
    expect(platform.individuals).toBe(accounts.length - made.length);
    await expect(app.get(InstituteService).detail(a.me.institute!.id)).rejects.toMatchObject({ status: 404 });
  });
  it('goes away with its class, when the visitor leaves and after two days', async () => {
    const [a, b] = [await teach(), await teach()];
    const left = async (id: string) => [(await db.select().from(institutes).where(eq(institutes.id, id))).length, (await db.select().from(users).where(eq(users.instituteId, id))).length];
    expect((await a.call('DELETE', '/sample')).status).toBe(200);
    expect(await left(a.me.institute!.id)).toEqual([0, 0]);
    expect(await left(b.me.institute!.id)).toEqual([1, 25]);
    await db.update(users).set({ createdAt: new Date(Date.now() - 3 * 864e5) }).where(eq(users.id, b.me.id));
    await app.get(SampleService).tidy();
    expect(await left(b.me.institute!.id)).toEqual([0, 0]);
  });
});

describe('control tower', () => {
  const saved = async (call: Call) => (await call<{ items: { id: string }[] }>('GET', '/documents')).body.items[0]!.id;
  const runs = async (call: Call) => (await call<{ items: RunInfo[] }>('GET', '/runs')).body.items;
  it('records one run with nested steps and the calls each step made', async () => {
    const a = await sample();
    const r = await ask(a, 'What does a join do?', { selected: [await saved(a)] });
    const run = (await a<RunDetail>('GET', `/runs/${r.runId}`)).body;
    expect(run).toMatchObject({ kind: 'Assistant', about: 'What does a join do?', status: 'succeeded', fault: null });
    const outer = run.steps.find((s) => s.name === 'Search your documents')!;
    expect(run.steps.filter((s) => s.parentId === outer.id).map((s) => s.name)).toEqual(['Read the chosen documents', 'Write and check the answer']);
    expect(run.steps.flatMap((s) => s.calls)).toHaveLength(run.calls);
    expect((await runs(a)).filter((x) => x.kind !== 'Assistant')).toEqual([]);
    const b = await sample();
    expect((await b('GET', `/runs/${r.runId}`)).status).toBe(404);
    expect((await a<{ run: null }>('GET', '/runs/live')).body.run).toBeNull();
  });
  it.each([['outage', 'transient', 'How much have I studied?'], ['nonsense', 'validation', 'How much have I studied?'], ['search', 'permanent', 'What does a join do?']])('recovers from "%s", once, for one learner', async (fault, errorClass, question) => {
    const [a, b] = await Promise.all([sample(), sample()]);
    await a('POST', '/runs/fault', { fault });
    const about = async (call: Call) => ({ selected: fault === 'search' ? [await saved(call)] : [] });
    const [mine, other] = await Promise.all([ask(a, question, await about(a)), ask(b, question, await about(b))]);
    expect(mine.reply.length).toBeGreaterThan(5);
    const run = (await a<RunDetail>('GET', `/runs/${mine.runId}`)).body;
    expect(run).toMatchObject({ status: 'succeeded', fault, problems: 1 });
    expect(run.steps.flatMap((s) => s.calls).filter((c) => !c.ok).map((c) => c.errorClass)).toEqual([errorClass]);
    expect((await b<RunDetail>('GET', `/runs/${other.runId}`)).body).toMatchObject({ fault: null, problems: 0 });
    await ask(a, question, await about(a));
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

it('knows when someone asks what their own file says', () => {
  expect(['According to my Java conventions document, how long can a line be?', 'what does the letter say about prisoners', 'Does my paper mention BLEU?'].map(aboutFile)).toEqual([true, true, true]);
  expect(['What is a left join?', 'How many hours did I study?', 'What should I do next?'].some(aboutFile)).toBe(false);
});

it.each([
  ['I want to learn SQL in six weeks, one hour every day', '2027-02-07'], ['मैं 6 weeks में SQL सीखना चाहती हूँ, हर दिन 1 hour', '2027-02-07'], ['ମୁଁ 6 weeks-ରେ ପ୍ରତିଦିନ 1 hour SQL ଶିଖିବାକୁ ଚାହୁଁଛି', '2027-02-07'], ['6 వారాల్లో SQL నేర్చుకోవాలి', '2027-02-07'],
  ['दो महीने में', '2027-02-27'], ['in 45 days', '2027-02-10'], ['2 months', '2027-02-27'], ['learn it in 3 months, 5 days a week', '2027-03-27'],
  ['1 hour every day', null], ['by 15 March', null], ['I had 2 weeks off, finish in 6 weeks', null], ['module 3 weekly tests', null],
])('counts the days in "%s" itself', (text, end) => {
  expect(spanEnd(text, '2026-12-27')).toBe(end);
});

it('uses its own count only when the model meant the same length of time', () => {
  const by = (message: string, i: object) => {
    const p = propose({ action: 'fill_goal', reply: '', title: 'Learn SQL', background: 'new', daily_minutes: 60, study_days: null, deadline: null, deadline_in_days: null, topics: [], new_topics: [], sessions: [], documents: [], ...i } as unknown as Intent, { today: '2026-12-27', goal: null, documents: [] }, { message, form: null } as never).proposal;
    return p?.kind === 'goal' ? p.form.deadline : null;
  };
  expect(by('SQL in 6 weeks', { deadline: '2027-02-10' })).toBe('2027-02-07');
  expect(by('SQL in 6 weeks', { deadline: '2025-02-10' })).toBe('2027-02-07');
  expect(by('SQL by 1 June, I did 6 weeks before', { deadline: '2027-06-01' })).toBe('2027-06-01');
});

it('says so when a plan cannot use the time they asked for', () => {
  const goal = { id: 'g', status: 'draft', title: 'Learn', topics: [{ id: 't', title: 'One', objective: 'Do it', minutes: 120, requires: [] }], sessions: [], dailyMinutes: 120, studyDays: [1, 2, 3], deadline: '2027-02-01', today: '2026-12-26', feasibility: { finish: '2027-01-02' } } as unknown as Goal;
  const say = (message: string, daily_minutes: number) => propose({ action: 'change_plan', reply: '', study_days: null, deadline: null, deadline_in_days: null, topics: [], new_topics: [], sessions: [], documents: [], daily_minutes } as unknown as Intent, { today: '2026-12-26', goal, documents: [] }, { message } as never).reply;
  // The model sometimes rounds it up by itself, so the words of the learner decide.
  expect([say('only 30 minutes a day', 30), say('only 30 minutes a day', 60)].every((r) => r.startsWith('The least a plan can use is 1 h a day'))).toBe(true);
  expect(say('make it 3 hours a day', 180)).toBe('Here is what I would do. Is this right?');
});
