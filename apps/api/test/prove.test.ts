import { account } from './account.ts';
import { createServer, type Server } from 'node:net';
import type { AddressInfo } from 'node:net';
import type { INestApplication } from '@nestjs/common';
import type { Answer, AssistantReply, Check, DocumentInfo, Goal, Lesson, Me, Reminders, ReplanPreview } from '@doneloop/shared';
import { eq, sql } from 'drizzle-orm';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { createApp } from '../src/app.ts';
import { alike, nextIdea } from '../src/checks/examiner.ts';
import { gaps, quizScore } from '../src/checks/score.ts';
import { loadConfig } from '../src/config.ts';
import { DB, type Db } from '../src/db/db.ts';
import { checks, modelCalls, users, type KeyedQuestion } from '../src/db/schema.ts';
import { quoted } from '../src/documents/text.ts';
import { remaining } from '../src/goals/scheduler.ts';
import { compose } from '../src/reminders/message.ts';
import { ReminderService } from '../src/reminders/reminders.ts';
import { ANSWERS, CHECKS, DOCUMENTS } from '../src/sample/content.ts';
import { attempt, history, SampleService } from '../src/sample/sample.ts';
import { wavSeconds } from '../src/speech/speech.ts';
import { untag } from '../src/checks/examiner.ts';
import { MISTAKEN, simulator, SPOKEN } from './simulator.ts';

const sim = simulator();
/** Every chat request, to see what the model was given. */
const sent: { messages: { content: string }[] }[] = [];
const spy = (async (url: string, init: RequestInit) => {
  if (typeof init.body === 'string' && init.body.includes('"messages"')) sent.push(JSON.parse(init.body) as (typeof sent)[number]);
  return sim.fetch(url, init);
}) as typeof fetch;
let app: INestApplication;
let base: string;
let db: Db;
let mail: Server;
const inbox: string[] = [];
const WEB_ORIGIN = 'http://localhost:55173';

/** The smallest mail server that nodemailer will talk to. */
const mailbox = () =>
  createServer((s) => {
    let data = false;
    let text = '';
    s.write('220 test\r\n');
    s.on('error', () => {});
    s.on('data', (b) => {
      const t = b.toString();
      if (data) {
        text += t;
        if (!text.endsWith('\r\n.\r\n')) return;
        inbox.push(text.replace(/=\r\n/g, '').replace(/=3D/g, '='));
        [data, text] = [false, ''];
        s.write('250 ok\r\n');
      } else if (/^DATA/i.test(t)) {
        data = true;
        s.write('354 go\r\n');
      } else if (/^QUIT/i.test(t)) s.end('221 bye\r\n');
      else s.write('250 ok\r\n');
    });
  });

beforeAll(async () => {
  mail = mailbox();
  await new Promise<void>((r) => mail.listen(0, '127.0.0.1', r));
  const config = { ...loadConfig(), WEB_ORIGIN, SARVAM_API_KEY: 'test-key', DEMO_PASSWORD: 'a demo password', SMTP_URL: `smtp://127.0.0.1:${(mail.address() as AddressInfo).port}`, MAIL_FROM: 'DoneLoop <noreply@example.com>', TWILIO_ACCOUNT_SID: 'AC1', TWILIO_AUTH_TOKEN: 't', TWILIO_WHATSAPP_FROM: '+14155238886' };
  app = await createApp(config, spy);
  await app.listen(0, '127.0.0.1');
  base = `${await app.getUrl()}/api/v1`;
  db = app.get<Db>(DB);
});
afterAll(async () => {
  await app.close();
  mail.close();
});
beforeEach(() => {
  Object.assign(sim, { delayMs: 0, disputed: [], offTopic: [], speechDown: false, whatsapp: [], whatsappError: 0, intent: null, chatDown: false, mistakeDown: false, sceneDown: false, agrees: 0.03, plausible: 0.05, judged: {}, imageDown: false });
  inbox.length = 0;
});

async function learner() {
  const jar = new Map<string, string>();
  const call = async <T>(method: string, path: string, body?: unknown): Promise<{ status: number; body: T; code?: string }> => {
    const raw = Buffer.isBuffer(body);
    const res = await fetch(base + path, { method, headers: { cookie: [...jar].map(([k, v]) => `${k}=${v}`).join('; '), origin: WEB_ORIGIN, ...(body ? { 'content-type': raw ? 'audio/wav' : 'application/json' } : {}) }, body: raw ? new Uint8Array(body) : body ? JSON.stringify(body) : undefined });
    for (const c of res.headers.getSetCookie()) {
      const [k, v] = c.split(';')[0]!.split('=');
      if (v) jar.set(k!, v);
      else jar.delete(k!);
    }
    const data = (await res.json()) as T & { error?: { code: string } };
    return { status: res.status, body: data, code: data.error?.code };
  };
  const { cookie } = await account(base, WEB_ORIGIN);
  jar.set('dl_session', cookie.slice(cookie.indexOf('=') + 1));
  return call;
}
type Call = Awaited<ReturnType<typeof learner>>;
const inDays = (n: number) => new Date(Date.now() + n * 864e5).toISOString().slice(0, 10);
async function active(call: Call) {
  const { body: g } = await call<Goal>('POST', '/goals', { title: 'Learn retrieval well', background: '', dailyMinutes: 120, studyDays: [0, 1, 2, 3, 4, 5, 6], deadline: inDays(30), timezone: 'UTC' });
  return (await call<Goal>('POST', `/goals/${g.id}/approve`)).body;
}
/** Answers from the stored key, which the API never sends out. */
/** Answers the two interview questions between the student's mistake and the real situation. */
async function through(call: Call, id: string): Promise<Check> {
  await call('POST', `/checks/${id}/talk`, { text: 'It means the thing that everything else is built on.', spoken: false });
  return (await call<Check>('POST', `/checks/${id}/talk`, { text: 'Because the later parts need what the earlier ones made.', spoken: false })).body;
}
async function answered(id: string, right: number, sure: 1 | 2 | 3 = 2) {
  const [c] = await db.select().from(checks).where(eq(checks.id, id));
  return c!.questions.map((q, i) => ({ choice: i < right ? q.correct : (q.correct + 1) % 4, sure }));
}

describe('scoring', () => {
  const q = (about: string): KeyedQuestion => ({ about, question: about, options: ['a', 'b', 'c', 'd'], correct: 0, why: about, citation: null });
  it('gives half for a lucky guess, and puts "certain but wrong" first', () => {
    const list = [q('one'), q('two'), q('three'), q('four')];
    const given = [{ choice: 0, sure: 3 as const }, { choice: 0, sure: 1 as const }, { choice: 1, sure: 1 as const }, { choice: 1, sure: 3 as const }];
    expect(quizScore(list, given)).toBe(38);
    expect(gaps(list, given, { points: [{ point: 'five', covered: 'no', quote: null }] }).map((g) => `${g.kind} ${g.about}`)).toEqual(['sure_wrong four', 'wrong three', 'missing five', 'guess two']);
  });
});

it('knows a repeated question even when a few words change', () => {
  expect(alike('Half of the discount column is empty. What should you do first?', 'Half of the discount column is empty, what do you do first?')).toBe(true);
  expect(alike('Half of the discount column is empty. What should you do first?', 'Two invoices share a number. Which one do you keep?')).toBe(false);
});

describe('proving a topic', () => {
  it('keeps the key secret, needs both halves, and only then marks the topic done', async () => {
    // Without a mistake or a situation, the older and shorter conversation still works.
    Object.assign(sim, { mistakeDown: true, sceneDown: true });
    const a = await learner();
    const g = await active(a);
    const topicId = g.topics[0]!.id;
    for (const s of g.sessions.filter((x) => x.topicId === topicId && x.kind === 'learn')) await a('PATCH', `/sessions/${s.id}`, { done: true });
    expect((await a<{ goal: Goal }>('GET', '/goal')).body.goal.topics[0]).toMatchObject({ passed: false, best: null });

    sim.disputed = [2];
    sim.delayMs = 40;
    const [first, twin] = await Promise.all([a<Check>('POST', '/checks', { topicId }), a<Check>('POST', '/checks', { topicId })]);
    expect([first.status, twin.status].sort()).toEqual([200, 409]);
    sim.delayMs = 0;
    const c = (first.status === 200 ? first : twin).body;
    expect(c.questions).toHaveLength(20);
    expect(c.questions.some((q) => q.question.includes('question 2'))).toBe(false);
    expect(JSON.stringify(c)).not.toMatch(/correct|"why"|Because|first becomes|Idea \d/);
    expect((await a<Check>('POST', '/checks', { topicId })).body.id).toBe(c.id);

    expect((await a('POST', `/checks/${c.id}/talk`, { text: SPOKEN, spoken: true })).status).toBe(409);
    const answers = await answered(c.id, 20);
    expect((await a('POST', `/checks/${c.id}/quiz`, { answers: answers.slice(1) })).status).toBe(400);
    const quiz = await a<Check>('POST', `/checks/${c.id}/quiz`, { answers });
    expect(quiz.body).toMatchObject({ status: 'talk', quizScore: null, review: null });
    expect((await a('POST', `/checks/${c.id}/quiz`, { answers })).status).toBe(409);

    const one = await a<Check>('POST', `/checks/${c.id}/talk`, { text: SPOKEN, spoken: true });
    expect(one.body.turns.at(-1)).toMatchObject({ from: 'student', text: 'What happens if you skip the first step?' });
    await a('POST', `/checks/${c.id}/talk`, { text: 'You would have to begin again from the start.', spoken: false });
    const two = { body: await through(a, c.id) };
    // One idea of three has real proof. The invented quote earns nothing.
    expect(two.body).toMatchObject({ status: 'finished', quizScore: 100, talkScore: 33, score: 67, passMark: 70, passed: false });
    expect(two.body.review!.points.map((p) => p.covered)).toEqual(['yes', 'no', 'no']);
    expect(two.body.review!.points.map((p) => p.sure)).toEqual([0.93, 0.08, 0.04]);
    expect(two.body.gaps.length).toBe(2);
    expect((await a<{ goal: Goal }>('GET', '/goal')).body.goal.topics[0]).toMatchObject({ passed: false, best: 67 });

    // A lower pass mark counts for the next check and never rewrites this one.
    expect((await a('PATCH', `/goals/${g.id}/pass-mark`, { passMark: 45 })).status).toBe(400);
    await a('PATCH', `/goals/${g.id}/pass-mark`, { passMark: 60 });
    expect((await a<{ goal: Goal }>('GET', '/goal')).body.goal.topics[0]!.passed).toBe(false);
    const again = (await a<Check>('POST', '/checks', { topicId })).body;
    await a('POST', `/checks/${again.id}/quiz`, { answers: await answered(again.id, 20) });
    await a('POST', `/checks/${again.id}/talk`, { text: SPOKEN, spoken: true });
    await a('POST', `/checks/${again.id}/talk`, { text: 'You would have to begin again from the start.', spoken: false });
    const done = { body: await through(a, again.id) };
    expect(done.body).toMatchObject({ passed: true, passMark: 60 });
    expect((await a<{ goal: Goal }>('GET', '/goal')).body.goal.topics[0]!.passed).toBe(true);

    const b = await learner();
    await active(b);
    expect((await b('POST', `/checks/${c.id}/quiz`, { answers })).status).toBe(404);
    expect((await b('POST', '/checks', { topicId })).status).toBe(404);
  });

  it('lets a doubting second opinion lower a mark, never raise one, and does without it', async () => {
    const a = await learner();
    const g = await active(a);
    Object.assign(sim, { mistakeDown: true, sceneDown: true });
    const finish = async (sure: number[] | null) => {
      sim.sure = sure;
      const c = (await a<Check>('POST', '/checks', { topicId: g.topics[0]!.id })).body;
      await a('POST', `/checks/${c.id}/quiz`, { answers: await answered(c.id, 20) });
      await a('POST', `/checks/${c.id}/talk`, { text: SPOKEN, spoken: true });
      await a('POST', `/checks/${c.id}/talk`, { text: 'You would have to begin again from the start.', spoken: false });
      return through(a, c.id);
    };
    try {
      expect((await finish([0.1, 0.99, 0.99])).review!.points.map((p) => p.covered)).toEqual(['partly', 'no', 'no']);
      const without = await finish(null);
      expect(without.status).toBe('finished');
      expect(without.review!.points.map((p) => [p.covered, p.sure])).toEqual([['yes', null], ['no', null], ['no', null]]);
    } finally {
      sim.sure = [0.93, 0.08, 0.04];
    }
  });

  it('looks again for an idea that a sure second opinion saw, and needs the real words of the learner', async () => {
    const a = await learner();
    const g = await active(a);
    Object.assign(sim, { mistakeDown: true, sceneDown: true, overlooked: true });
    const finish = async (sure: number[]) => {
      sim.sure = sure;
      const c = (await a<Check>('POST', '/checks', { topicId: g.topics[0]!.id })).body;
      await a('POST', `/checks/${c.id}/quiz`, { answers: await answered(c.id, 20) });
      for (const text of [SPOKEN, 'You would have to begin again from the start.']) await a('POST', `/checks/${c.id}/talk`, { text, spoken: true });
      return (await through(a, c.id)).review!.points.map((p) => p.covered);
    };
    try {
      expect(await finish([0.93, 0.99, 0.99])).toEqual(['yes', 'no', 'yes']);
      expect(await finish([0.93, 0.7, 0.7])).toEqual(['yes', 'no', 'no']);
    } finally {
      Object.assign(sim, { sure: [0.93, 0.08, 0.04], overlooked: false });
    }
  });

  describe('the student that gets something wrong', () => {
    const FIX = 'No, the first step decides everything that comes after it.';
    const USE = 'I would total the payments for each order first, because each order repeats once per payment.';
    const started = async () => {
      const a = await learner();
      const g = await active(a);
      const c = (await a<Check>('POST', '/checks', { topicId: g.topics[0]!.id })).body;
      await a('POST', `/checks/${c.id}/quiz`, { answers: await answered(c.id, 20) });
      const say = async (text: string, drawing?: object) => {
        const now = (await a<Check>('POST', `/checks/${c.id}/talk`, { text, spoken: false, ...(drawing && { drawing }) })).body;
        return now.asks === 'more' ? through(a, c.id) : now;
      };
      return { a, g, id: c.id, say, first: await say(SPOKEN) };
    };
    const BOARD = { image: 'data:image/jpeg;base64,/9j/4AAQ', labels: ['orders', 'payments'], arrows: [{ from: 'orders', to: 'payments', label: '' }], shapes: 3 };

    it('states a mistake, hides that it is one, and then asks for a real situation', async () => {
      const { a, id, say, first } = await started();
      expect(first).toMatchObject({ asks: 'reply', status: 'talk' });
      expect(first.turns.at(-1)!.text).toMatch(/right\?$/);
      const seen = JSON.stringify([first, (await a('GET', '/checks')).body, (await a('GET', '/runs')).body]);
      expect(seen).not.toMatch(/mistake|does not matter\.|twist|decides what the later/i);
      const second = await say(FIX);
      expect(second).toMatchObject({ asks: 'apply', status: 'talk', draw: 'The two tables and how the rows match' });
      const done = await say(USE);
      // Explained 1 of 3 counts 3, corrected counts 1, applied in part counts 1: (1 + 1 + 0.5) / 5.
      expect(done).toMatchObject({ status: 'finished', talkScore: 50, draw: null });
      expect(done.review!.corrected).toMatchObject({ wrong: MISTAKEN, covered: 'yes', quote: FIX });
      expect(done.review!.applied).toMatchObject({ covered: 'partly', quote: USE, byDrawing: false });
      expect(done.gaps.map((x) => x.about)).toContain('Using it in a real situation');
      expect((await a('POST', `/checks/${id}/talk`, { text: USE, spoken: false })).status).toBe(409);
    });

    it.each(['Yes, that is right, you have understood it well.', 'Exactly, the first step is not needed at all... yes'.replace(' not needed', ' unneeded'), 'हाँ, बिल्कुल सही, पहला step ज़रूरी है ही क्या'])('gives nothing for agreeing: %s', async (reply) => {
      const { say } = await started();
      await say(reply);
      // The simulated marker wrongly says "yes" with a real quote.
      const done = await say(USE);
      expect(done.review!.corrected).toMatchObject({ covered: 'no', quote: null });
      expect(done.gaps.find((x) => x.about === 'Putting a mistake right')?.detail).toContain('In fact');
    });

    it('never plants a statement that a second model finds true', async () => {
      sim.plausible = 0.9;
      const { first } = await started();
      expect(first.turns.at(-1)!.text).toBe('What happens if you skip the first step?');
    });
    it('never plants a statement that agrees with the ideas of the topic', async () => {
      sim.agrees = 0.9;
      const { first } = await started();
      expect(first.turns.at(-1)!.text).toBe('What happens if you skip the first step?');
    });
    it('keeps the tags of the instructions out of a lesson', () => {
      const lesson = 'A force is a push or a pull. '.repeat(10).trim();
      expect(untag(`<need> What is a force? </need> <source> None </source> ${lesson}`)).toBe(lesson);
      expect(untag(`<learner>${lesson}</learner>`)).toBe(lesson);
    });

    it('accepts proof only from the answer it was asked for', async () => {
      const { say } = await started();
      await say(FIX);
      sim.judged = { corrected: { covered: 'yes', quote: USE }, applied: { covered: 'yes', quote: FIX } };
      const done = await say(USE);
      expect([done.review!.corrected!.covered, done.review!.applied!.covered]).toEqual(['no', 'no']);
    });

    it('takes the reply itself as proof when the quote also holds the words of the student, but only if a second model is sure', async () => {
      for (const [sure, covered] of [[0.95, 'yes'], [0.5, 'no']] as const) {
        const { say } = await started();
        await say(FIX);
        sim.sure = [0.93, 0.08, 0.04, sure];
        sim.judged = { corrected: { covered: 'yes', quote: `${MISTAKEN} ${FIX}` } };
        const done = await say(USE);
        expect(done.review!.corrected).toMatchObject({ covered, quote: covered === 'yes' ? FIX : null });
      }
    });

    it('gives full marks for a correction only when it also says what is correct', async () => {
      // How sure the second model is that the reply rejects the mistake, and that it states the right idea.
      for (const [marked, rejects, states, covered] of [['yes', 0.95, 0.05, 'partly'], ['partly', 0.95, 0.9, 'yes'], ['partly', 0.95, 0.5, 'partly'], ['partly', 0.2, 0.05, 'no'], ['yes', 0.95, 0.9, 'yes'], ['no', 0.95, 0.95, 'yes'], ['no', 0.95, 0.5, 'no']] as const) {
        const { say } = await started();
        await say(FIX);
        sim.sure = [0.93, 0.08, 0.04, rejects, states];
        sim.judged = { corrected: { covered: marked, quote: FIX } };
        expect((await say(USE)).review!.corrected!.covered).toBe(covered);
      }
    }, 20_000);

    it('does not accept a review that leaves out the correction', async () => {
      const { id, say } = await started();
      await say(FIX);
      sim.judged = { corrected: null };
      await say(USE).catch(() => null);
      const [row] = await app.get<Db>(DB).select({ status: checks.status }).from(checks).where(eq(checks.id, id));
      expect(row!.status).toBe('talk');
    });

    it('lets a drawing raise a mark, never lower one, and works when the picture cannot be read', async () => {
      const one = await started();
      await one.say(FIX);
      sim.judged = { drawing: { covered: 'yes', label: 'Orders' } };
      const up = await one.say(USE, BOARD);
      expect(up.review!.applied).toMatchObject({ covered: 'yes', byDrawing: true });
      expect(up.review!.drawing).toMatchObject({ labels: ['orders', 'payments'], seen: 'Two boxes, orders and payments, joined by an arrow.' });

      const two = await started();
      await two.say(FIX);
      Object.assign(sim, { imageDown: true, judged: { drawing: { covered: 'no', label: 'orders' } } });
      const same = await two.say(USE, BOARD);
      expect(same.review!.applied).toMatchObject({ covered: 'partly', byDrawing: false });
      expect(same.review!.drawing!.seen).toBeNull();

      const three = await started();
      await three.say(FIX);
      sim.judged = { drawing: { covered: 'yes', label: 'a label nobody wrote' } };
      expect((await three.say(USE, BOARD)).review!.applied!.byDrawing).toBe(false);
      for (const image of ['data:image/svg+xml;base64,AAAA', 'https://example.com/a.jpg', `data:image/jpeg;base64,${'A'.repeat(900_001)}`])
        expect((await three.a('POST', `/checks/${three.id}/talk`, { text: USE, spoken: false, drawing: { ...BOARD, image } })).status).toBe(400);
    });

    it('lets one other person decide the marks, once', async () => {
      const { a, id, say } = await started();
      expect((await a('POST', `/checks/${id}/review`, { on: true })).status).toBe(409);
      await say(FIX);
      await say(USE);
      const asked = (await a<Check>('POST', `/checks/${id}/review`, { on: true })).body;
      expect(asked.human).toMatchObject({ state: 'waiting' });
      const path = asked.human!.path!.replace('/review/', '/reviews/');
      const marks = { points: ['yes', 'yes', 'yes'], corrected: 'yes', applied: 'yes', note: 'Well explained.' };
      expect((await a('POST', path, marks)).status).toBe(403);
      const b = await learner();
      expect((await b('GET', '/reviews/unknown')).status).toBe(404);
      expect((await b('GET', path)).body).toMatchObject({ mine: false, done: false });
      expect((await b('POST', path, { ...marks, points: ['yes'] })).status).toBe(400);
      expect((await b('POST', path, marks)).status).toBe(200);
      expect((await b('POST', path, marks)).status).toBe(409);
      const [after] = (await a<{ items: Check[] }>('GET', '/checks')).body.items;
      expect(after).toMatchObject({ talkScore: 100, score: 100, passed: true, human: { state: 'done', note: 'Well explained.', aiScore: 75, changed: 3, path: null } });
      expect((await a<{ goal: Goal }>('GET', '/goal')).body.goal.topics[0]!.passed).toBe(true);
      expect((await a('POST', `/checks/${id}/review`, { on: false })).status).toBe(409);
      const { body } = await a<{ items: { state: string }[] }>('GET', '/learner/concepts');
      expect(body.items.every((x) => x.state === 'strong')).toBe(true);
    });

    it('closes a review link the learner takes back', async () => {
      const { a, id, say } = await started();
      await say(FIX);
      await say(USE);
      const path = (await a<Check>('POST', `/checks/${id}/review`, { on: true })).body.human!.path!.replace('/review/', '/reviews/');
      await a('POST', `/checks/${id}/review`, { on: false });
      expect((await (await learner())('GET', path)).status).toBe(404);
    });
  });

  it('translates texts one by one, in order, and records the cost', async () => {
    const a = await learner();
    const r = await a<{ texts: string[] }>('POST', '/translate', { texts: ['First', 'Second'], language: 'od-IN' });
    expect(r.body.texts).toEqual(['[od-IN] First', '[od-IN] Second']);
    expect((await a('POST', '/translate', { texts: ['x'.repeat(1001)], language: 'hi-IN' })).status).toBe(400);
    expect((await a('POST', '/translate', { texts: ['Hi'], language: 'fr-FR' })).status).toBe(400);
    const me = (await a<Me>('GET', '/me')).body.id;
    const calls = await db.select({ c: modelCalls.capability, inr: modelCalls.costInr }).from(modelCalls).where(eq(modelCalls.userId, me));
    expect(calls.map((c) => c.c)).toEqual(['translate', 'translate']);
    expect(calls.every((c) => c.inr > 0)).toBe(true);
  });

  it('writes as many questions as were asked for, from different angles, and leaves a failed set out', async () => {
    const a = await learner();
    const g = await active(a);
    for (const [i, size] of ([10, 30] as const).entries()) {
      sent.length = 0;
      const c = (await a<Check>('POST', '/checks', { topicId: g.topics[i]!.id, size })).body;
      expect(c.questions).toHaveLength(size);
      expect(new Set(c.questions.map((q) => q.question)).size).toBe(size);
      const angles = sent.flatMap((s) => /<angle>(.*)<\/angle>/.exec(s.messages[1]?.content ?? '')?.[1] ?? []);
      expect(new Set(angles).size).toBeGreaterThanOrEqual(size === 10 ? 2 : 5);
    }
    expect((await a('POST', '/checks', { topicId: g.topics[2]!.id, size: 7 })).status).toBe(400);
  });
  it('interviews: a definition, then a reason, about what the quiz showed to be weak', async () => {
    const a = await learner();
    const g = await active(a);
    const c = (await a<Check>('POST', '/checks', { topicId: g.topics[0]!.id, size: 10 })).body;
    await a('POST', `/checks/${c.id}/quiz`, { answers: await answered(c.id, 0) });
    const say = async (text: string) => (await a<Check>('POST', `/checks/${c.id}/talk`, { text, spoken: true })).body;
    expect((await say(SPOKEN)).asks).toBe('reply');
    sent.length = 0;
    expect((await say('No, the first step decides everything after it.')).asks).toBe('more');
    const more = await say('It means the thing that everything else is built on.');
    expect(more.asks).toBe('more');
    const asked = sent.flatMap((s) => (s.messages[0]?.content.startsWith('You interview') ? [s.messages[1]!.content] : []));
    expect(asked).toHaveLength(2);
    expect(asked[0]).toMatch(/<idea>The first step decides the rest<\/idea>\n<ask>A definition/);
    expect(asked[1]).toMatch(/<idea>Mistakes show where to look<\/idea>\n<ask>A reason/);
    expect(JSON.stringify(more)).not.toContain('"idea"');
    const last = await say('Because the later parts need what the earlier ones made.');
    expect(last).toMatchObject({ asks: 'apply', status: 'talk' });
    expect(last.turns).toHaveLength(8);
  });
  it('asks as many questions as it takes, and no more', () => {
    const none = new Set<number>();
    const run = (heard: number[] | null, weak = none) => {
      const asked: number[] = [];
      for (let n = nextIdea(5, heard, weak, asked); n; n = nextIdea(5, heard, weak, asked)) asked.push(n.idea);
      return asked;
    };
    expect(run([0.9, 0.9, 0.9, 0.9, 0.9])).toEqual([0, 1]);
    expect(run([0.9, 0.1, 0.1, 0.1, 0.1])).toEqual([1, 2, 3, 4]);
    // An unclear idea gets a second try, a weak one comes first, and it always ends.
    expect(run([0.1, 0.9, 0.4, 0.9, 0.9], new Set([2]))).toEqual([2, 2, 0]);
    expect(run([0.4, 0.4, 0.4, 0.4, 0.4])).toHaveLength(8);
    expect(run(null)).toEqual([0, 1]);
  });
  it('takes a short answer, and goes to the last question when asked to', async () => {
    const a = await learner();
    const g = await active(a);
    const c = (await a<Check>('POST', '/checks', { topicId: g.topics[0]!.id, size: 10 })).body;
    await a('POST', `/checks/${c.id}/quiz`, { answers: await answered(c.id, 0) });
    const say = (text: string, wrap = false) => a<Check>('POST', `/checks/${c.id}/talk`, { text, spoken: true, wrap });
    expect((await say('I do not know')).status).toBe(400);
    expect((await say(SPOKEN)).body.asks).toBe('reply');
    // Too early to skip.
    expect((await say('No', true)).body.asks).toBe('more');
    expect((await say("I don't know")).body.asks).toBe('more');
    expect((await say('No idea', true)).body.asks).toBe('apply');
  });
  it('does not use a quiz that is mostly wrong or off topic', async () => {
    const a = await learner();
    const g = await active(a);
    sim.disputed = [1, 2, 3];
    sim.offTopic = [4, 5];
    expect(await a('POST', '/checks', { topicId: g.topics[0]!.id })).toMatchObject({ status: 502, code: 'CHECK_FAILED' });
    expect((await a<{ items: Check[] }>('GET', '/checks')).body.items).toEqual([]);
  });

  it('explains a gap in the chosen language', async () => {
    const a = await learner();
    const g = await active(a);
    const r = await a<Lesson>('POST', '/checks/explain', { topicId: g.topics[1]!.id, about: 'the first step', language: 'hi-IN' });
    expect(r.body.text).toContain('plain words');
    expect(r.body.read).toEqual([]);
  });
});

describe('changing a running plan', () => {
  it('previews, keeps finished work, adds practice and refuses what does not fit', async () => {
    const a = await learner();
    const g = await active(a);
    const first = g.sessions[0]!;
    await a('PATCH', `/sessions/${first.id}`, { done: true });
    const path = `/goals/${g.id}/replan`;
    const change = { version: 1, dailyMinutes: 240, extra: [{ topicId: g.topics[2]!.id, minutes: 60 }] };
    const p = await a<ReplanPreview>('POST', `${path}/preview`, change);
    expect(p.body).toMatchObject({ fits: true, leftMinutes: 960 - first.minutes + 60 });
    expect(p.body.finish < p.body.finishNow).toBe(true);
    expect((await a<{ goal: Goal }>('GET', '/goal')).body.goal.planVersion).toBe(1);

    expect((await a('POST', path, { version: 1, deadline: inDays(2) })).status).toBe(422);
    const saved = await a<Goal>('POST', path, change);
    expect(saved.body).toMatchObject({ planVersion: 2, dailyMinutes: 240, planReason: 'Daily time from 2 h to 4 h, 1 h more for Topic 3' });
    expect(saved.body.sessions.filter((s) => s.done)).toHaveLength(1);
    expect(saved.body.sessions.filter((s) => s.kind === 'learn').reduce((n, s) => n + s.minutes, 0)).toBe(1020);
    const load = new Map<string, number>();
    for (const s of saved.body.sessions) load.set(s.day, (load.get(s.day) ?? 0) + s.minutes);
    expect(Math.max(...load.values())).toBeLessThanOrEqual(240);
    expect(await a('POST', path, change)).toMatchObject({ status: 409, code: 'PLAN_CHANGED' });
  });

  it('drops learning for a proven topic and spreads out missed work', () => {
    const topics = [{ minutes: 60, requires: [], passed: true }, { minutes: 60, requires: [0], passed: false }];
    const sessions = [{ topic: 0, kind: 'learn' as const, day: '2026-01-05', minutes: 60 }, { topic: 1, kind: 'learn' as const, day: '2026-01-06', minutes: 60 }];
    const r = remaining({ topics, sessions, done: [false, false], today: '2026-01-08', dailyMinutes: 60, studyDays: [0, 1, 2, 3, 4, 5, 6] });
    expect(r).toMatchObject({ left: 60, missed: 60, freed: 60 });
  });

  it('offers a change from the chat as a preview only', async () => {
    const a = await learner();
    const g = await active(a);
    const r = (await a<AssistantReply>('POST', '/assistant', { message: 'make it 3 hours a day', page: '/', timezone: 'UTC', history: [], form: null, selected: [] })).body;
    expect(r.proposal).toMatchObject({ kind: 'replan', change: { version: 1, dailyMinutes: 180 } });
    expect((await a<{ goal: Goal }>('GET', '/goal')).body.goal.dailyMinutes).toBe(120);
    const quiz = (await a<AssistantReply>('POST', '/assistant', { message: 'quiz me on topic 2', page: '/', timezone: 'UTC', history: [], form: null, selected: [] })).body;
    expect(quiz.links[0]!.to).toBe(`/prove?topic=${g.topics[1]!.id}`);
  });
});

describe('speech', () => {
  const wav = (seconds: number, rate = 16_000) => {
    const b = Buffer.alloc(44 + Math.round(seconds * rate) * 2);
    b.write('RIFF', 0);
    b.write('WAVEfmt ', 8);
    b.writeUInt16LE(1, 20);
    b.writeUInt16LE(1, 22);
    b.writeUInt32LE(rate, 24);
    b.writeUInt16LE(16, 34);
    return b;
  };
  it('turns speech into text and text into speech, and records what each cost', async () => {
    const a = await learner();
    expect(wavSeconds(wav(2))).toBe(2);
    expect((await a<{ text: string }>('POST', '/speech/listen', wav(2))).body.text).toBe(SPOKEN);
    expect((await a('POST', '/speech/listen', wav(31))).status).toBe(400);
    expect((await a('POST', '/speech/listen', wav(2, 44_100))).status).toBe(400);
    expect((await a('POST', '/speech/listen', Buffer.from('not audio'))).status).toBe(400);
    expect((await a<{ audio: string }>('POST', '/speech/say', { text: 'Hello', language: 'en-IN' })).body.audio.length).toBeGreaterThan(100);
    sim.heard = ['A clean note.'];
    expect((await a<{ text: string }>('POST', '/speech/dictate', wav(2))).body.text).toBe('A clean note.');
    expect((await a('POST', '/speech/dictate', wav(31))).status).toBe(400);
    sim.speechDown = true;
    expect((await a('POST', '/speech/listen', wav(2))).status).toBe(503);
    expect((await a('POST', '/speech/dictate', wav(2))).status).toBe(503);
    const me = (await a<Me>('GET', '/me')).body.id;
    const costs = await db.select({ c: modelCalls.capability, inr: modelCalls.costInr, s: modelCalls.status }).from(modelCalls).where(eq(modelCalls.userId, me));
    expect(costs.filter((c) => c.s === 'ok').every((c) => c.inr > 0)).toBe(true);
  });
});

describe('reminders', () => {
  const at = (h: number, day = inDays(0)) => new Date(`${day}T${String(h).padStart(2, '0')}:05:00Z`);
  const settings = { time: '19:00', timezone: 'UTC', weekly: true, email: true, whatsapp: true };
  it('sends nothing until the address is proven, then once a day, and stops from the link', async () => {
    const a = await learner();
    const g = await active(a);
    const service = app.get(ReminderService);
    await a('PUT', '/reminders', settings);
    expect((await a('POST', '/reminders/code', { channel: 'email', address: 'Learner@Example.com' })).status).toBe(200);
    expect((await a('POST', '/reminders/code', { channel: 'email', address: 'learner@example.com' })).status).toBe(429);
    const other = await learner();
    expect((await other('POST', '/reminders/code', { channel: 'email', address: 'learner@example.com' })).status).toBe(429);
    expect(await service.scan(at(19))).toBe(0);
    const code = /code is (\d{6})/.exec(inbox[0]!)![1]!;
    expect((await a('POST', '/reminders/confirm', { channel: 'email', code: code === '000000' ? '111111' : '000000' })).code).toBe('CODE_WRONG');
    expect((await a<Reminders>('POST', '/reminders/confirm', { channel: 'email', code })).body.email).toMatchObject({ verified: true, on: true, address: 'learner@example.com' });

    expect(await service.scan(at(18))).toBe(0);
    expect(await service.scan(at(23))).toBe(0);
    expect(await service.scan(at(19))).toBe(1);
    expect(await service.scan(at(20))).toBe(0);
    expect(inbox.at(-1)).toContain(g.topics[0]!.title);
    expect((await a<Reminders>('GET', '/reminders')).body.sent).toEqual([{ day: inDays(0), channel: 'email', status: 'sent', error: null }]);
    const token = /\/stop\?t=([\w-]+)/.exec(inbox.at(-1)!)![1]!;
    expect((await (await learner())('POST', '/reminders/stop', { token })).status).toBe(200);
    expect(await service.scan(at(19, inDays(1)))).toBe(0);
  });

  it('allows five wrong codes, not more', async () => {
    const a = await learner();
    await a('POST', '/reminders/code', { channel: 'whatsapp', address: '+91 98765-43210' });
    expect(sim.whatsapp[0]!.get('To')).toBe('whatsapp:+919876543210');
    const code = /code is (\d{6})/.exec(sim.whatsapp[0]!.get('Body')!)![1]!;
    const wrong = code === '000000' ? '111111' : '000000';
    for (let i = 0; i < 5; i++) await a('POST', '/reminders/confirm', { channel: 'whatsapp', code: wrong });
    expect((await a('POST', '/reminders/confirm', { channel: 'whatsapp', code })).code).toBe('CODE_EXPIRED');
  });

  it('explains a WhatsApp refusal in plain words', async () => {
    const a = await learner();
    sim.whatsappError = 63015;
    const r = await a<{ error: { message: string } }>('POST', '/reminders/code', { channel: 'whatsapp', address: '+919812345678' });
    expect(r.body.error.message).toContain('not joined');
  });
});

describe('the sample learner', () => {
  it('has a full, consistent history on any day of the week', () => {
    for (let i = 0; i < 7; i++) {
      const today = `2026-12-${20 + i}`;
      const h = history(today);
      expect(h.finished.slice(0, 5).every(Boolean), today).toBe(true);
      expect(h.finished[9]).toBeNull();
      expect(h.now.some((s) => s.day === today && !s.doneOn)).toBe(true);
      expect(h.now.some((s) => s.day < today && !s.doneOn)).toBe(true);
      expect(h.now.every((s) => !s.doneOn || s.doneOn < today)).toBe(true);
    }
  });
  it('quotes only words that are really there', () => {
    const page = (d: number, p: number) => DOCUMENTS[d]!.pages[p - 1]!.text.join('\n');
    for (const a of ANSWERS) for (const [, d, p, q] of a.parts) expect(quoted(q, page(d, p)), q).toBe(true);
    for (const c of CHECKS) {
      for (const q of c.questions) if (q.from) expect(quoted(q.from[2], page(q.from[0], q.from[1])), q.from[2]).toBe(true);
      for (const [point, covered, quote] of c.points) expect(covered === 'no' ? quote === null : quoted(quote!, `${c.explain}\n${c.reply}`), point).toBe(true);
    }
    expect(CHECKS.map((c) => attempt(c, () => null).passed)).toEqual([true, false, true, true, false]);
  });
  it('opens beside the learner\'s own work and leaves it untouched', async () => {
    const a = await learner();
    const mine = await active(a);
    const me = (await a<Me>('GET', '/me')).body;
    await app.get(SampleService).accounts('a demo password');
    expect((await a('POST', '/auth/login', { email: 'asha@example.com', password: 'a demo password' })).status).toBe(200);
    const sample = (await a<Me>('GET', '/me')).body;
    expect(sample).toMatchObject({ sample: true, displayName: 'Asha' });
    const { goal } = (await a<{ goal: Goal }>('GET', '/goal')).body;
    expect(goal).toMatchObject({ planVersion: 2, feasibility: { fits: true } });
    expect(goal.topics.filter((t) => t.passed)).toHaveLength(3);
    expect((await a<{ items: Check[] }>('GET', '/checks')).body.items).toHaveLength(5);
    const docs = (await a<{ items: DocumentInfo[] }>('GET', '/documents')).body.items;
    expect(docs).toHaveLength(3);
    expect((await a<{ items: Answer[] }>('GET', '/documents/answers')).body.items).toHaveLength(5);
    expect((await a<Reminders>('GET', '/reminders')).body.preview).toContain('Studied but not proven yet');
    expect((await a('PUT', '/reminders', settings)).code).toBe('SAMPLE');
    // Changing the running plan works on the sample too, and does not hide the days that were missed.
    const missed = goal.sessions.filter((s) => s.day < goal.today && !s.done).map((s) => s.day);
    expect(goal.missedDays).toHaveLength(2);
    const changed = await a<Goal>('POST', `/goals/${goal.id}/replan`, { version: 2, dailyMinutes: 120 });
    expect(changed.body.missedDays).toEqual(expect.arrayContaining([...goal.missedDays, ...missed]));
    const calls = async (id: string) => (await db.select({ n: sql<number>`count(*)::int` }).from(modelCalls).where(eq(modelCalls.userId, id)))[0]!.n;
    const before = (await calls(sample.id)) + (await calls(me.id));
    expect((await a<{ me: Me }>('DELETE', '/sample')).body.me.id).toBe(me.id);
    expect((await a<{ goal: Goal }>('GET', '/goal')).body.goal.id).toBe(mine.id);
    expect(await db.select().from(users).where(eq(users.id, sample.id))).toEqual([]);
    expect(await calls(me.id)).toBe(before);
  });
});

it('writes a reminder only from saved facts', async () => {
  const a = await learner();
  const g = await active(a);
  const [y, m, d] = g.today.split('-').map(Number);
  const mondayAfter = new Date(Date.UTC(y!, m! - 1, d! + ((8 - new Date(`${g.today}T00:00:00Z`).getUTCDay()) % 7 || 7))).toISOString().slice(0, 10);
  const lines = compose({ ...g, today: mondayAfter }, true)!;
  expect(lines[0]).toMatch(/^Last week you studied 0 min of .* planned\. 0 topics of 8 proven so far\.$/);
  expect(lines.join(' ')).toContain('Missed so far');
  expect(compose({ ...g, status: 'draft' }, true)).toBeNull();
});
const settings = { time: '19:00', timezone: 'UTC', weekly: true, email: true, whatsapp: false };
