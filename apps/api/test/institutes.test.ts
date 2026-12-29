import type { INestApplication } from '@nestjs/common';
import { AI_PRICES, type AiPriceSettings } from '@doneloop/shared';
import type { AssistantReply, Check, ClassReport, Course, Group, Goal, InstituteDetail, InstituteRow, Me, MyInstitute, NewLogin, NewLogins, OpenCourse, Person, Platform, Role } from '@doneloop/shared';
import { and, eq, isNotNull, sql } from 'drizzle-orm';
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { createApp } from '../src/app.ts';
import { ADMIN, elsewhere, kindNamed, SUPER, StaffAssistant } from '../src/assistant/staff.ts';
import { honest } from '../src/assistant/agent.ts';
import { dates } from '../src/assistant/records.ts';
import { check } from '../src/assistant/sql.ts';
import { CONFIG, loadConfig } from '../src/config.ts';
import { DB, type Db } from '../src/db/db.ts';
import { checks, concepts, courses, evidence, goals, institutes, modelCalls, topics, users } from '../src/db/schema.ts';
import { ClassService, statusOf } from '../src/institutes/class.ts';
import { temporaryPassword } from '../src/institutes/institutes.ts';
import { INSTITUTES } from '../src/institutes/seed-content.ts';
import { seedInstitutes } from '../src/institutes/seed.ts';
import { PriceService } from '../src/runs/prices.ts';
import { RunService } from '../src/runs/runs.ts';
import { SarvamService } from '../src/sarvam/sarvam.ts';
import { hashPassword } from '../src/session/password.ts';
import { simulator, SPOKEN } from './simulator.ts';

// Each test makes whole institutes and signs many people in, and a password check is slow on purpose.
vi.setConfig({ testTimeout: 20_000 });

const ORIGIN = 'http://localhost:55173';
const PASSWORD = 'quiet river lantern';
const NOBODY = '00000000-0000-4000-8000-000000000000';
const sim = simulator();
let app: INestApplication;
let base: string;
let db: Db;
let hash: string;
beforeAll(async () => {
  app = await createApp({ ...loadConfig(), WEB_ORIGIN: ORIGIN, SARVAM_API_KEY: 'test-key' }, sim.fetch);
  await app.listen(0, '127.0.0.1');
  base = `${await app.getUrl()}/api/v1`;
  db = app.get<Db>(DB);
  hash = await hashPassword(PASSWORD);
  await db.insert(users).values({ email: 'boss@example.com', displayName: 'Boss', role: 'super', passwordHash: hash });
});
afterAll(() => app.close());
beforeEach(() => void Object.assign(sim, { intent: null, steps: [], thoughts: [], conceptsDown: false, mistakeDown: true, sceneDown: true }));

let address = 0;
const from = () => `10.9.${++address >> 8}.${address & 255}`;
type Reply<T> = { status: number; body: T & { error?: { code: string; message: string } } };
interface Browser { <T = object>(method: string, path: string, body?: unknown): Promise<Reply<T>>; cookie: string }
function browser(cookie = ''): Browser {
  const ip = from();
  const call = Object.assign(async (method: string, path: string, body?: unknown) => {
    const res = await fetch(base + path, { method, headers: { cookie: call.cookie, origin: ORIGIN, 'x-forwarded-for': ip, ...(body !== undefined && { 'content-type': 'application/json' }) }, body: body === undefined ? undefined : JSON.stringify(body) });
    const set = res.headers.getSetCookie().find((c) => c.startsWith('dl_session='));
    if (set) call.cookie = set.split(';')[0]!;
    return { status: res.status, body: await res.json() };
  }, { cookie }) as Browser;
  return call;
}
async function login(email: string, password = PASSWORD) {
  const b = browser();
  const r = await b<Me>('POST', '/auth/login', { email, password });
  if (r.status !== 200) throw new Error(`No sign-in: ${r.body.error?.message}`);
  return b;
}
/** Signs in with a temporary password and replaces it. */
async function settle({ person, password }: NewLogin) {
  const b = await login(person.email!, password);
  expect((await b('POST', '/auth/password', { current: password, next: `${PASSWORD} now` })).status).toBe(200);
  return b;
}
let n = 0;
/** A new institute with one admin, both ready to use. */
async function institute(boss: Browser) {
  const { body: i } = await boss<InstituteRow>('POST', '/super/institutes', { name: `Institute ${++n}`, kind: 'school', city: 'Pune' });
  const { body: a } = await boss<NewLogin>('POST', `/super/institutes/${i.id}/people`, { name: `Admin ${n}`, email: `admin${n}@example.com`, role: 'admin' });
  return { id: i.id, name: i.name, admin: await settle(a), adminId: a.person.id };
}
const student = async (admin: Browser, name = `Student ${++n}`) => {
  const { body } = await admin<NewLogin>('POST', '/institute/people', { name, email: `student${++n}@example.com` });
  return Object.assign(await settle(body), { id: body.person.id });
};
const soon = (days: number) => new Date(Date.now() + days * 864e5).toISOString().slice(0, 10);
const course = (title = 'Algebra') => ({ title, dueOn: soon(60), passMark: 70, topics: [{ title: 'Letters for numbers', objective: 'Use a letter for a number', minutes: 60, requires: [] }, { title: 'Equations', objective: 'Solve an equation', minutes: 60, requires: [0] }] });
const START = { dailyMinutes: 60, studyDays: [0, 1, 2, 3, 4, 5, 6], timezone: 'Asia/Kolkata', replace: false };
const published = async (admin: Browser, title?: string) => {
  const { body: c } = await admin<Course>('POST', '/institute/courses', course(title));
  expect((await admin<Course>('POST', `/institute/courses/${c.id}/publish`)).body.status).toBe('published');
  return c.id;
};
const ask = (b: Browser, message: string) => b<AssistantReply>('POST', '/assistant', { message, page: '/', timezone: 'Asia/Kolkata', history: [], form: null, selected: [] });

describe('who may open what', () => {
  /** Every address in the app and who may use it. "known" means signed in, and nothing more. */
  const ALL: Role[] = ['learner', 'admin', 'super'];
  const RULES: [RegExp, Role[] | 'public' | 'known'][] = [
    [/^\w+ \/health/, 'public'], [/^GET \/api\/v1\/me\/current$/, 'public'], [/^POST \/api\/v1\/auth\/(register|login|logout)$/, 'public'], [/^POST \/api\/v1\/reminders\/stop$/, 'public'],
    [/^GET \/api\/v1\/me$/, 'known'], [/^POST \/api\/v1\/auth\/password$/, 'known'], [/^PATCH \/api\/v1\/me$/, ALL],
    [/ \/api\/v1\/super\//, ['super']], [/ \/api\/v1\/institute(\/|$)/, ['admin']],
    [/^GET \/api\/v1\/join\//, ALL], [/ \/api\/v1\/join/, ['learner']], [/ \/api\/v1\/courses/, ['learner']],
    [/ \/api\/v1\/(assistant|chats|speech|translate|runs|reviews|integrations)(\/|$)/, ALL], [/ \/api\/v1\/checks\/:id\/review$/, ALL], [/ \/api\/v1\/documents/, ['learner', 'admin']],
    [/^DELETE \/api\/v1\/sample$/, ['learner', 'admin']],
    [/ \/api\/v1\/(goal|goals|sessions|checks|tests|learner|reminders)(\/|$)/, ['learner']],
  ];
  it('gives every address a rule, and keeps it for every role', async () => {
    const boss = await login('boss@example.com');
    const { admin } = await institute(boss);
    const who = { learner: await student(admin), admin, super: boss, out: browser() };
    const stack = (app.getHttpAdapter().getInstance() as { router: { stack: { route?: { path: string; methods: Record<string, boolean> } }[] } }).router.stack;
    const list = stack.flatMap(({ route }) => (route ? Object.keys(route.methods).map((m) => `${m.toUpperCase()} ${route.path}`) : [])).filter((r) => /^(GET|POST|PUT|PATCH|DELETE) \/(api|health)/.test(r));
    expect(list.length).toBeGreaterThan(80);
    expect(list.filter((r) => !RULES.some(([p]) => p.test(r)))).toEqual([]);
    const wrong: string[] = [];
    for (const r of list) {
      const rule = RULES.find(([p]) => p.test(r))![1];
      if (rule === 'public') continue;
      const [method, path] = r.split(' ') as [string, string];
      const to = path.replace('/api/v1', '').replace(':page', '1').replace(/:\w+/g, NOBODY);
      for (const [role, b] of Object.entries(who)) {
        const { status, body } = await b(method, to, ['POST', 'PUT', 'PATCH'].includes(method) ? {} : undefined);
        const closed = status === 401 ? 'out' : status === 403 && body.error?.code === 'FORBIDDEN' ? 'forbidden' : 'open';
        const want = role === 'out' ? 'out' : rule === 'known' || rule.includes(role as Role) ? 'open' : 'forbidden';
        if (closed !== want) wrong.push(`${r} as ${role}: ${closed}, not ${want}`);
        if (status >= 500 && !(body.error?.code === 'PROVIDER_UNAVAILABLE')) wrong.push(`${r} as ${role}: ${status}`);
      }
    }
    expect(wrong).toEqual([]);
  }, 60_000);

  it('lets no request make a super admin or choose an institute', async () => {
    const { admin, id } = await institute(await login('boss@example.com'));
    const b = browser();
    for (const extra of [{ role: 'super' }, { role: 'admin' }, { instituteId: id }, { managed: true }]) expect((await b('POST', '/auth/register', { email: `x${++n}@example.com`, password: PASSWORD, displayName: 'X', ...extra })).status).toBe(400);
    expect((await b<Me>('POST', '/auth/register', { email: `x${++n}@example.com`, password: PASSWORD, displayName: 'X' })).body).toMatchObject({ role: 'learner', institute: null, managed: false, mustChangePassword: false });
    for (const extra of [{ role: 'super' }, { instituteId: id }]) expect((await b('PATCH', '/me', { displayName: 'X', ...extra })).status).toBe(400);
    for (const extra of [{ role: 'admin' }, { instituteId: NOBODY }]) expect((await admin('POST', '/institute/people', { name: 'X', email: `x${++n}@example.com`, ...extra })).status).toBe(400);
    const boss = await login('boss@example.com');
    expect((await boss('POST', `/super/institutes/${id}/people`, { name: 'X', email: `x${++n}@example.com`, role: 'super' })).status).toBe(400);
  });
  it('has the database refuse impossible roles too', async () => {
    for (const bad of [{ role: 'admin' as const }, { role: 'super' as const, instituteId: (await db.select().from(institutes).limit(1))[0]!.id }, { managed: true }, { role: 'teacher' as 'admin' }]) await expect(db.insert(users).values({ displayName: 'X', ...bad })).rejects.toThrow();
  });
});

describe('institutes', () => {
  it('are made by a super admin, with names, counts and a log', async () => {
    const boss = await login('boss@example.com');
    const a = await institute(boss);
    expect((await boss('POST', '/super/institutes', { name: a.name.toUpperCase(), kind: 'school', city: 'PUNE' })).body.error?.code).toBe('NAME_TAKEN');
    expect((await boss('POST', '/super/institutes', { name: a.name, kind: 'school', city: 'Nashik' })).status).toBe(200);
    expect((await boss('POST', '/super/institutes', { name: 'X1', kind: 'palace', city: 'Pune' })).status).toBe(400);
    await student(a.admin, 'Nila');
    const { body } = await boss<InstituteDetail>('GET', `/super/institutes/${a.id}`);
    expect(body.institute).toMatchObject({ admins: 1, students: 1, active: 1, courses: 0, paused: false });
    expect(body.people.map((p) => [p.name, p.role])).toEqual([[expect.stringMatching(/^Admin/), 'admin'], ['Nila', 'learner']]);
    expect(body.activity.map((x) => [x.action, x.about])).toEqual([['Added a student', 'Nila'], ['Added an admin', expect.stringMatching(/^Admin/)], ['Created the institute', '']]);
    expect(JSON.stringify(body)).not.toMatch(/password|hash|token/i);
    expect((await boss('GET', `/super/institutes/${NOBODY}`)).status).toBe(404);
    const all = (await boss<Platform>('GET', '/super/institutes')).body;
    expect(all.institutes.find((i) => i.id === a.id)).toMatchObject({ students: 1 });
  });

  it('makes a temporary password that has to be changed before anything else', async () => {
    const { admin } = await institute(await login('boss@example.com'));
    const { body: made } = await admin<NewLogin>('POST', '/institute/people', { name: 'Ravi', email: `ravi${++n}@example.com` });
    expect(made.password).toMatch(/^[a-zA-Z3-9]{14}$/);
    const b = await login(made.person.email!, made.password);
    expect((await b<Me>('GET', '/me')).body).toMatchObject({ mustChangePassword: true, managed: true });
    for (const [m, p] of [['GET', '/goal'], ['GET', '/chats'], ['PATCH', '/me'], ['GET', '/courses']] as const) expect((await b(m, p, m === 'PATCH' ? { displayName: 'X' } : undefined)).body.error?.code).toBe('PASSWORD_CHANGE');
    const other = await login(made.person.email!, made.password);
    expect((await b('POST', '/auth/password', { current: 'wrong', next: PASSWORD })).body.error?.code).toBe('WRONG_PASSWORD');
    expect((await b('POST', '/auth/password', { current: made.password, next: made.password })).body.error?.code).toBe('SAME_PASSWORD');
    expect((await b('POST', '/auth/password', { current: made.password, next: 'password123' })).body.error?.code).toBe('WEAK_PASSWORD');
    expect((await b('POST', '/auth/password', { current: made.password, next: PASSWORD })).status).toBe(200);
    expect((await b('GET', '/goal')).status).toBe(200);
    expect((await other('GET', '/me')).status).toBe(401);
    await expect(login(made.person.email!, made.password)).rejects.toThrow();
    // A new one signs them out everywhere.
    const { body: again } = await admin<NewLogin>('POST', `/institute/people/${made.person.id}/password`);
    expect((await b('GET', '/me')).status).toBe(401);
    expect(again.password).not.toBe(made.password);
    await login(made.person.email!, again.password);
  });
  it('makes passwords that are long, random and easy to copy', () => {
    const list = Array.from({ length: 300 }, temporaryPassword);
    expect(new Set(list).size).toBe(300);
    expect(list.every((p) => /^[a-zA-Z0-9]{14}$/.test(p) && !/[0O1Il]/.test(p))).toBe(true);
  });

  it('adds a list, and says why someone was left out', async () => {
    const { admin } = await institute(await login('boss@example.com'));
    const free = `list${++n}@example.com`;
    const { body } = await admin<NewLogins>('POST', '/institute/people/list', { people: [{ name: 'A', email: free }, { name: 'B', email: free.toUpperCase() }, { name: 'C', email: 'boss@example.com' }] });
    expect(body.added.map((a) => a.person.name)).toEqual(['A']);
    expect(body.refused.map((r) => r.email)).toEqual([free, 'boss@example.com']);
    // The existing account was not touched.
    expect((await db.select().from(users).where(eq(users.email, 'boss@example.com')))[0]).toMatchObject({ role: 'super', instituteId: null, managed: false });
  });

  it('is joined with the link by someone who agrees, who can leave with all their work', async () => {
    const boss = await login('boss@example.com');
    const a = await institute(boss);
    const { joinToken } = (await a.admin<MyInstitute>('GET', '/institute')).body;
    const b = browser();
    const { body: me } = await b<Me>('POST', '/auth/register', { email: `own${++n}@example.com`, password: PASSWORD, displayName: 'Own' });
    expect((await b(`GET`, `/join/${joinToken}`)).body).toMatchObject({ name: a.name });
    expect((await b('GET', '/join/not-a-link')).status).toBe(404);
    await b('POST', '/chats', { topicId: null });
    expect((await b('POST', `/join/${joinToken}`)).status).toBe(200);
    expect((await b<Me>('GET', '/me')).body).toMatchObject({ institute: { name: a.name }, managed: false });
    expect((await b('POST', `/join/${joinToken}`)).status).toBe(409);
    // It is their own account, so nobody here may set its password.
    expect((await a.admin('POST', `/institute/people/${me.id}/password`)).body.error?.code).toBe('NOT_MANAGED');
    expect((await boss('POST', `/super/institutes/${a.id}/people/${me.id}/password`)).body.error?.code).toBe('NOT_MANAGED');
    expect((await b('DELETE', '/join')).status).toBe(200);
    expect((await b<Me>('GET', '/me')).body.institute).toBeNull();
    // An old link stops working once there is a new one.
    await a.admin('POST', '/institute/link');
    expect((await b('POST', `/join/${joinToken}`)).status).toBe(404);
    const made = await student(a.admin);
    expect((await made('DELETE', '/join')).body.error?.code).toBe('MANAGED');
    expect((await a.admin('DELETE', `/institute/people/${made.id}`)).status).toBe(200);
    expect((await made<Me>('GET', '/me')).body).toMatchObject({ institute: null, managed: false, role: 'learner' });
  });

  it('stops its own accounts when paused, and not someone who joined with their own', async () => {
    const boss = await login('boss@example.com');
    const a = await institute(boss);
    const made = await student(a.admin);
    const { joinToken } = (await a.admin<MyInstitute>('GET', '/institute')).body;
    const own = browser();
    await own('POST', '/auth/register', { email: `own${++n}@example.com`, password: PASSWORD, displayName: 'Own' });
    await own('POST', `/join/${joinToken}`);
    expect((await boss<InstituteRow>('PATCH', `/super/institutes/${a.id}`, { paused: true })).body.paused).toBe(true);
    for (const b of [a.admin, made]) {
      expect((await b('GET', '/chats')).body.error?.code).toBe('PAUSED');
      expect((await b<Me>('GET', '/me')).body.institute?.paused).toBe(true);
    }
    expect((await own('GET', '/goal')).status).toBe(200);
    expect((await own<{ items: OpenCourse[] }>('GET', '/courses')).body.items).toEqual([]);
    await boss('PATCH', `/super/institutes/${a.id}`, { paused: false });
    expect((await a.admin('GET', '/chats')).status).toBe(200);
  });
});

describe('two institutes', () => {
  it('cannot reach each other with any id', async () => {
    const boss = await login('boss@example.com');
    const [a, b] = [await institute(boss), await institute(boss)];
    const theirs = await student(b.admin, 'Theirs');
    const courseId = await published(b.admin, 'Their course');
    const draft = (await b.admin<Course>('POST', '/institute/courses', course('Their draft'))).body.id;
    const before = JSON.stringify([await db.select().from(users).where(eq(users.id, theirs.id)), await db.select().from(courses).where(eq(courses.instituteId, b.id))]);
    for (const [m, p, body] of [
      ['POST', `/institute/people/${theirs.id}/password`], ['DELETE', `/institute/people/${theirs.id}`], ['POST', `/institute/people/${b.adminId}/password`], ['DELETE', `/institute/people/${b.adminId}`],
      ['PUT', `/institute/courses/${courseId}`, course('Mine now')], ['PUT', `/institute/courses/${draft}`, course('Mine now')], ['DELETE', `/institute/courses/${draft}`], ['POST', `/institute/courses/${draft}/publish`],
    ] as const) expect([p, (await a.admin(m, p, body)).status]).toEqual([p, 404]);
    // An admin manages students, not other admins, and not the own account.
    expect((await a.admin('DELETE', `/institute/people/${a.adminId}`)).status).toBe(404);
    // Even the super admin has to name the right institute.
    expect((await boss('DELETE', `/super/institutes/${a.id}/people/${theirs.id}`)).status).toBe(404);
    expect(JSON.stringify([await db.select().from(users).where(eq(users.id, theirs.id)), await db.select().from(courses).where(eq(courses.instituteId, b.id))])).toBe(before);

    const mine = await student(a.admin);
    expect((await mine('POST', `/courses/${courseId}/start`, START)).status).toBe(404);
    expect((await mine<{ items: OpenCourse[] }>('GET', '/courses')).body.items).toEqual([]);
    for (const p of ['/institute/people', '/institute/courses', '/institute/class', '/institute/activity']) expect(JSON.stringify((await a.admin('GET', p)).body)).not.toMatch(/Their/);
  });

  it('keeps every row an admin can ask about to their own institute', async () => {
    const boss = await login('boss@example.com');
    const [a, b] = [await institute(boss), await institute(boss)];
    await student(b.admin, 'Hidden Person');
    await published(b.admin, 'Hidden course');
    await student(a.admin, 'Seen Person');
    await published(a.admin, 'Seen course');
    sim.steps = [{ tool: 'records', queries: ['students', 'courses', 'activity'].map((table) => ({ title: table, sql: `SELECT * FROM ${table}`, chart: null })) }, { tool: 'finish', text: 'Here it is.' }];
    const { body } = await ask(a.admin, 'show me everyone');
    const text = JSON.stringify(body);
    expect(text).toMatch(/Seen Person/);
    expect(text).not.toMatch(/Hidden/);
    expect(JSON.stringify(sim.thoughts)).not.toMatch(/Hidden/);
    expect(body.steps).toContain(`Only from ${a.name}`);
    // Every table, not only the ones asked for.
    const rows = JSON.stringify(await app.get(StaffAssistant).class(a.id));
    expect(rows).toMatch(/Seen course/);
    expect(rows).not.toMatch(/Hidden/);
    // Named, it is refused before any AI is asked.
    const calls = sim.thoughts.length;
    expect((await ask(a.admin, `show me the students of ${b.name}`)).body.reply).toMatch(new RegExp(`only see ${a.name}`));
    expect(sim.thoughts.length).toBe(calls);
    // Tables of another role do not exist here.
    sim.steps = [{ tool: 'records', queries: [{ title: 'All', sql: 'SELECT * FROM institutes', chart: null }] }, { tool: 'finish', text: 'I could not find it.', own_knowledge: true }];
    expect((await ask(a.admin, 'list everything')).body.tables).toEqual([]);
    expect(JSON.stringify(sim.thoughts)).toMatch(/There is no table institutes/);
  });
  it('stops counting a student who moved to another institute', async () => {
    const boss = await login('boss@example.com');
    const [a, b] = [await institute(boss), await institute(boss)];
    const id = await published(a.admin);
    const own = browser();
    await own('POST', '/auth/register', { email: `own${++n}@example.com`, password: PASSWORD, displayName: 'Mover' });
    await own('POST', `/join/${(await a.admin<MyInstitute>('GET', '/institute')).body.joinToken}`);
    expect((await own<Goal>('POST', `/courses/${id}/start`, START)).status).toBe(200);
    expect((await a.admin<{ items: Course[] }>('GET', '/institute/courses')).body.items[0]!.started).toBe(1);
    await own('DELETE', '/join');
    await own('POST', `/join/${(await b.admin<MyInstitute>('GET', '/institute')).body.joinToken}`);
    expect((await a.admin<{ items: Course[] }>('GET', '/institute/courses')).body.items[0]!.started).toBe(0);
    expect((await a.admin<{ items: ClassReport[] }>('GET', '/institute/class')).body.items[0]!.students).toEqual([]);
    expect((await b.admin<{ items: ClassReport[] }>('GET', '/institute/class')).body.items).toEqual([]);
    // The plan and its work stay with the student.
    expect((await own<{ goal: Goal }>('GET', '/goal')).body.goal.title).toBe('Algebra');
  });
});

describe('a course', () => {
  it('goes from a draft to a proven topic and the right figures on the class page', async () => {
    const { admin } = await institute(await login('boss@example.com'));
    const [asha, ravi, meera] = [await student(admin, 'Asha'), await student(admin, 'Ravi'), await student(admin, 'Meera')];
    const { body: draft } = await admin<Course>('POST', '/institute/courses', course());
    expect((await asha<{ items: OpenCourse[] }>('GET', '/courses')).body.items).toEqual([]);
    expect((await asha('POST', `/courses/${draft.id}/start`, START)).status).toBe(404);
    // The AI fails halfway. Nothing is published, and the next try finishes it.
    sim.conceptsDown = true;
    expect((await admin('POST', `/institute/courses/${draft.id}/publish`)).status).toBe(503);
    expect((await admin<{ items: Course[] }>('GET', '/institute/courses')).body.items[0]!.status).toBe('draft');
    sim.conceptsDown = false;
    await admin('POST', `/institute/courses/${draft.id}/publish`);
    expect((await admin('POST', `/institute/courses/${draft.id}/publish`)).status).toBe(409);
    expect((await admin('DELETE', `/institute/courses/${draft.id}`)).status).toBe(409);
    // After publishing, only the title and the date change.
    const { body: later } = await admin<Course>('PUT', `/institute/courses/${draft.id}`, { ...course('Algebra 1'), topics: [{ title: 'Other', objective: 'Other thing', minutes: 60, requires: [] }] });
    expect([later.title, later.topics.length]).toEqual(['Algebra 1', 2]);

    const { body: goal } = await asha<Goal>('POST', `/courses/${draft.id}/start`, START);
    expect(goal).toMatchObject({ status: 'active', title: 'Algebra 1', passMark: 70 });
    expect(goal.sessions.filter((s) => s.kind === 'learn').reduce((m, s) => m + s.minutes, 0)).toBe(120);
    expect((await asha('POST', `/courses/${draft.id}/start`, START)).status).toBe(409);
    await ravi('POST', `/courses/${draft.id}/start`, START);
    const calls = await db.$count(modelCalls, eq(modelCalls.name, 'concepts'));

    const prove = async (b: Browser, topicId: string, right: boolean) => {
      const { body: c } = await b<Check>('POST', '/checks', { topicId });
      const [row] = await db.select().from(checks).where(eq(checks.id, c.id));
      await b('POST', `/checks/${c.id}/quiz`, { answers: row!.questions.map((q) => ({ choice: right ? q.correct : (q.correct + 1) % 4, sure: 3 })) });
      await b('POST', `/checks/${c.id}/talk`, { text: SPOKEN, spoken: true });
      let now: Check;
      do now = (await b<Check>('POST', `/checks/${c.id}/talk`, { text: SPOKEN, spoken: true })).body;
      while (now.status === 'talk');
      return now;
    };
    const good = await prove(asha, goal.topics[0]!.id, true);
    const raviGoal = (await ravi<{ goal: Goal }>('GET', '/goal')).body.goal;
    const bad = await prove(ravi, raviGoal.topics[0]!.id, false);
    expect([good.status, bad.status, bad.passed]).toEqual(['finished', 'finished', false]);
    // The class shares its concepts, so nobody's check paid for new ones.
    expect(await db.$count(modelCalls, eq(modelCalls.name, 'concepts'))).toBe(calls);

    const { body } = await admin<{ items: ClassReport[] }>('GET', '/institute/class');
    const report = body.items[0]!;
    const of = (name: string) => report.students.find((s) => s.name === name)!;
    expect(of('Asha')).toMatchObject({ checks: 1, average: good.score, topics: 2, place: 1, proven: good.passed ? 1 : 0 });
    expect(of('Ravi')).toMatchObject({ checks: 1, average: bad.score, status: 'needs help', place: 2, proven: 0 });
    expect(of('Meera')).toMatchObject({ checks: 0, average: null, status: 'not started', place: null });
    expect(report.topics[0]).toMatchObject({ title: 'Letters for numbers', checked: 2, passed: good.passed ? 1 : 0, average: Math.round((good.score! + bad.score!) / 2) });
    expect(report.topics[1]).toMatchObject({ checked: 0, passed: 0, average: null });
    // Counted by hand from the evidence itself.
    const mine = await db.select({ user: evidence.userId, idea: concepts.name, result: evidence.result }).from(evidence).innerJoin(concepts, eq(concepts.id, evidence.conceptId)).innerJoin(topics, eq(topics.id, concepts.topicId)).innerJoin(goals, eq(goals.id, topics.goalId)).where(eq(goals.courseId, draft.id));
    const worth = { shown: 1, partly: 0.5, missing: 0, wrong: 0 };
    for (const k of report.ideas) {
      const by = Map.groupBy(mine.filter((e) => e.idea === k.name), (e) => e.user);
      const weak = [...by.values()].filter((l) => l.reduce((m, e) => m + worth[e.result], 0) / l.length < 0.75).length;
      expect([k.name, k.tested, k.weak]).toEqual([k.name, by.size, weak]);
    }
    expect(report.ideas.length).toBeGreaterThan(0);
    // A student's own words stay out of it.
    expect(JSON.stringify(body)).not.toContain(SPOKEN);
    expect(JSON.stringify(await app.get(StaffAssistant).class((await meera<Me>('GET', '/me')).body.institute!.id))).not.toContain(SPOKEN);
  }, 30_000);

  it('replaces a plan only when the student says so, and refuses one that does not fit', async () => {
    const { admin } = await institute(await login('boss@example.com'));
    const id = await published(admin);
    const b = await student(admin);
    const { body: g } = await b<Goal>('POST', '/goals', { title: 'Learn to cook well', background: '', dailyMinutes: 60, studyDays: [1, 2, 3], deadline: soon(90), timezone: 'UTC' });
    expect((await b('POST', `/courses/${id}/start`, START)).body.error?.code).toBe('HAS_PLAN');
    expect((await b<{ goal: Goal }>('GET', '/goal')).body.goal.id).toBe(g.id);
    expect((await b('POST', `/courses/${id}/start`, { ...START, replace: true })).status).toBe(200);
    expect((await db.select().from(goals).where(eq(goals.id, g.id)))[0]!.status).toBe('archived');

    const { body: late } = await admin<Course>('POST', '/institute/courses', { ...course('Too much'), dueOn: soon(3), topics: [{ title: 'Everything', objective: 'Learn everything', minutes: 1200, requires: [] }] });
    await admin('POST', `/institute/courses/${late.id}/publish`);
    const c = await student(admin);
    expect((await c('POST', `/courses/${late.id}/start`, START)).body.error?.code).toBe('INFEASIBLE_SCHEDULE');
    expect((await c<{ goal: Goal | null }>('GET', '/goal')).body.goal).toBeNull();
    for (const bad of [{ dueOn: soon(-1) }, { topics: [{ title: 'Loop', objective: 'Goes round', minutes: 60, requires: [0] }] }, { topics: [{ title: 'Far', objective: 'Points away', minutes: 60, requires: [9] }] }]) expect((await admin('POST', '/institute/courses', { ...course(), ...bad })).status).toBeGreaterThanOrEqual(400);
  });

  it('suggests topics from a syllabus without saving anything', async () => {
    const { admin } = await institute(await login('boss@example.com'));
    const { body } = await admin<{ topics: object[] }>('POST', '/institute/courses/suggest', { title: 'Physics', level: 'Class 12', syllabus: 'Unit 1: Electrostatics', documentId: null });
    expect(body.topics).toHaveLength(8);
    expect((await admin<{ items: Course[] }>('GET', '/institute/courses')).body.items).toEqual([]);
    expect((await admin('POST', '/institute/courses/suggest', { title: 'Physics', level: '', syllabus: '', documentId: NOBODY })).status).toBe(404);
  });
});

describe('rules for staff answers', () => {
  it('knows when a question is about another institute', () => {
    const others = ['Deccan Institute of Technology', "St. Mary's High School", 'Lakshya Coaching Centre', 'Sunrise Vidya Mandir'];
    const asks = (m: string) => elsewhere(m, 'Green Valley Public School', others, ['Lakshya Rao', 'Sameer Sharma', 'Class 10 Science']);
    for (const m of ['show me the students of Deccan Institute of Technology', 'weak topics at deccan', 'is my school better than st marys high school?', 'how is lakshya coaching centre', 'Compare us with Delhi Public School', 'students of Sunrise']) expect([m, asks(m)]).toEqual([m, true]);
    for (const m of ['How is Lakshya Rao doing', 'how is my school doing', 'How is Green Valley Public School doing?', 'is green valley doing well', 'Which College students need help', 'Show Class 10 Science results for our school', 'who is behind']) expect([m, asks(m)]).toEqual([m, false]);
  });
  it('keeps groups inside one institute, and gives a course only to its group', async () => {
    const boss = await login('boss@example.com');
    const [a, b] = [await institute(boss), await institute(boss)];
    const make = async (x: Browser, name: string) => (await x<Group>('POST', '/institute/groups', { name })).body;
    const [one, two, theirs] = [await make(a.admin, 'Batch 1'), await make(a.admin, 'Batch 2'), await make(b.admin, 'Batch 1')];
    expect((await a.admin('POST', '/institute/groups', { name: 'batch 1' })).body.error?.code).toBe('NAME_TAKEN');
    const [s, other] = [await student(a.admin), await student(b.admin)];
    // Another institute's group or person is not there, in every place that takes an id.
    const foreign = [
      a.admin('PATCH', `/institute/groups/${theirs.id}`, { name: 'Mine now' }), a.admin('DELETE', `/institute/groups/${theirs.id}`),
      a.admin('POST', '/institute/people/move', { people: [s.id], groupId: theirs.id }), a.admin('POST', '/institute/people/move', { people: [other.id], groupId: one.id }),
      a.admin('POST', '/institute/people', { name: 'X', email: `student${++n}@example.com`, groupId: theirs.id }), a.admin('POST', '/institute/people/list', { people: [{ name: 'X', email: `student${++n}@example.com` }], groupId: theirs.id }),
      a.admin('POST', '/institute/courses', { ...course(), groupId: theirs.id }),
    ];
    expect((await Promise.all(foreign)).map((r) => r.status)).toEqual(foreign.map(() => 404));
    await expect(db.update(users).set({ groupId: theirs.id }).where(eq(users.id, s.id))).rejects.toThrow();
    expect((await b.admin<{ items: Group[] }>('GET', '/institute/groups')).body.items).toMatchObject([{ name: 'Batch 1', learners: 0 }]);

    const { body: c } = await a.admin<Course>('POST', '/institute/courses', { ...course('For one'), groupId: one.id });
    await a.admin('POST', `/institute/courses/${c.id}/publish`);
    const offered = async () => (await s<{ items: OpenCourse[] }>('GET', '/courses')).body.items.length;
    await a.admin('POST', '/institute/people/move', { people: [s.id], groupId: two.id });
    expect(await offered()).toBe(0);
    expect((await s('POST', `/courses/${c.id}/start`, START)).status).toBe(404);
    const roster = async () => (await a.admin<{ items: ClassReport[] }>('GET', '/institute/class')).body.items[0]!.students.length;
    expect(await roster()).toBe(0);
    await a.admin('POST', '/institute/people/move', { people: [s.id], groupId: one.id });
    expect([await offered(), await roster()]).toEqual([1, 1]);
    expect((await s('POST', `/courses/${c.id}/start`, START)).status).toBe(200);
    // Moving on does not take away what someone started.
    await a.admin('POST', '/institute/people/move', { people: [s.id], groupId: two.id });
    expect([await offered(), await roster()]).toEqual([1, 1]);
    expect((await a.admin('DELETE', `/institute/groups/${one.id}`)).body.error?.code).toBe('IN_USE');
    expect((await a.admin('DELETE', `/institute/groups/${two.id}`)).status).toBe(200);
    expect((await a.admin<{ items: Person[] }>('GET', '/institute/people')).body.items.find((p) => p.id === s.id)!.groupId).toBeNull();
    await a.admin('POST', '/institute/people/move', { people: [s.id], groupId: one.id });
    expect((await a.admin('DELETE', `/institute/people/${s.id}`)).status).toBe(200);
  });
  it('never counts a student twice', async () => {
    const twice = { students: [{ student_id: 'a', course: 'One' }, { student_id: 'a', course: 'Two' }] };
    const ok = (sql: string, rows: Parameters<typeof check>[2] = twice) => () => check(sql, ADMIN.schema, rows);
    expect(ok('SELECT COUNT(*) AS n FROM students')).toThrow(/several rows/);
    expect(ok("SELECT COUNT(student) AS n FROM students WHERE status = 'needs help'")).toThrow(/DISTINCT student_id/);
    expect(ok('SELECT COUNT(DISTINCT student_id) AS n FROM students')).not.toThrow();
    expect(ok("SELECT COUNT(*) AS n FROM students WHERE course = 'One'")).not.toThrow();
    expect(ok('SELECT COUNT(*) AS n FROM students', { students: twice.students.slice(1) })).not.toThrow();
    // Joined by the name of the student only, someone in two courses would be counted twice.
    expect(ok('SELECT s.student, AVG(c.score) AS a FROM scores c JOIN students s ON s.student_id = c.student_id GROUP BY s.student', { ...twice, scores: [] })).toThrow(/Add course/);
    const boss = await login('boss@example.com');
    const { admin, id } = await institute(boss);
    await Promise.all([published(admin, 'One'), published(admin, 'Two'), student(admin), student(admin)]);
    const all = await app.get(StaffAssistant).class(id);
    // Nobody has to take both, so each is there once, in no course, until they pick one.
    expect(all.students.map((s) => [s.course, s.status])).toEqual([[null, 'not started'], [null, 'not started']]);
    expect(all.courses.map((c) => c.not_started)).toEqual([0, 0]);
    expect(all.institute[0]).toMatchObject({ students: 2, not_started: 2, need_help: 0 });
  });
  it('knows when a question names one type of institute', () => {
    expect(kindNamed('How many training institutes do I have?')).toBe('training institute');
    expect(kindNamed('Which engineering colleges are quiet?')).toBe('engineering college');
    expect(kindNamed('list universities and coaching centers')).toBe('university');
    // A name is not a question about a type.
    expect(kindNamed('How is SkillSetu Training Institute doing?')).toBeNull();
    expect(kindNamed('How many institutes do I have?')).toBeNull();
  });
  it('refuses a date with the wrong year, however it is written', () => {
    expect(dates('Fri, 15 Jan, 2027, January 2nd, 2027 and 2027-03-04')).toEqual(['2027-03-04', '2027-01-15', '2027-01-02']);
    const seen = 'Finishes: Fri, 15 Jan, 2027. Started 2026-01-20.';
    expect(honest('It finishes on 15 January 2027.', seen)).toBe(true);
    expect(honest('It finishes on 2027-01-15.', `${seen} 01`)).toBe(true);
    expect(honest('It finishes on 2026-01-15.', seen)).toBe(false);
  });
  it('puts a failed check before missed study, and allows one missed day', () => {
    const s = { started: true, proven: 1, topics: 3, failing: 0, behindMinutes: 0, dailyMinutes: 60 };
    expect([statusOf({ ...s, started: false }), statusOf(s), statusOf({ ...s, behindMinutes: 60 }), statusOf({ ...s, behindMinutes: 90 }), statusOf({ ...s, behindMinutes: 90, failing: 1 }), statusOf({ ...s, proven: 3 })]).toEqual(['not started', 'on track', 'on track', 'behind', 'needs help', 'finished']);
  });
});

describe('the made-up institutes', () => {
  it('are at least eight, of several kinds, with at least twenty students each, and add up', async () => {
    const old = await db.$count(modelCalls);
    const made = await seedInstitutes(db, hash);
    expect(made.length).toBe(INSTITUTES.length);
    expect(made.length).toBeGreaterThanOrEqual(8);
    expect(await seedInstitutes(db, hash)).toEqual([]);
    expect(await db.$count(modelCalls)).toBe(old);
    const { body } = await (await login('boss@example.com'))<Platform>('GET', '/super/institutes');
    const seeded = body.institutes.filter((i) => i.sample);
    expect(new Set(seeded.map((i) => i.kind)).size).toBeGreaterThanOrEqual(5);
    expect(seeded.every((i) => i.students >= 20 && i.courses === 2 && i.costInr === 0)).toBe(true);
    const all = await Promise.all(seeded.map((i) => app.get(ClassService).all(i.id)));
    for (const { reports, checks: list } of all) {
      expect(new Set(reports.flatMap((r) => r.students.map((s) => s.status))).size).toBeGreaterThanOrEqual(3);
      expect(list.length).toBeGreaterThan(10);
      for (const r of reports) for (const k of r.ideas) expect(k.weak).toBeLessThanOrEqual(k.tested);
    }
    // Nothing lies in the future, and every shared row belongs to one institute at both ends.
    const [bad] = await db.select({ n: sql<number>`count(*)::int` }).from(goals).innerJoin(users, eq(users.id, goals.userId)).innerJoin(courses, eq(courses.id, goals.courseId)).where(and(isNotNull(goals.courseId), sql`${users.instituteId} is distinct from ${courses.instituteId}`, eq(users.managed, true), sql`${users.email} like '%.example'`));
    expect(bad!.n).toBe(0);
    expect(await db.$count(users, sql`${users.lastActiveAt} > now()`)).toBe(0);
  }, 60_000);
  it('answers a super admin from the same figures as the page', async () => {
    const boss = await login('boss@example.com');
    const { body: p } = await boss<Platform>('GET', '/super/institutes');
    const rows = await app.get(StaffAssistant).platform();
    expect(rows.totals[0]).toMatchObject({ institutes: p.institutes.length, students: p.institutes.reduce((m, i) => m + i.students, 0), paused_institutes: p.institutes.filter((i) => i.paused).length, individuals: p.individuals });
    expect(rows.people.length).toBe(p.institutes.reduce((m, i) => m + i.students + i.admins, 0));
    expect(JSON.stringify(rows)).not.toMatch(/@/);
    const people = (await boss<{ people: Person[] }>('GET', `/super/institutes/${p.institutes.find((i) => i.sample)!.id}`)).body.people;
    expect(people.length).toBeGreaterThan(20);
  });
});

describe('AI prices and limits', () => {
  const at = '/super/ai-prices';
  it('count from the next call, stop the AI at the limit, and are kept', async () => {
    const boss = await login('boss@example.com');
    const { body: before } = await boss<AiPriceSettings>('GET', at);
    expect(before).toMatchObject({ prices: AI_PRICES, limits: { perPerson: 50 }, changedBy: null });
    const spend = async () => {
      let cost = 0;
      await app.get(SarvamService).client.chat([{ role: 'user', content: 'ready' }], { onCall: (r) => void (cost += r.costInr) });
      return cost;
    };
    const old = await spend();
    expect(old).toBeGreaterThan(0);
    try {
      const prices = { ...AI_PRICES, chatIn: 20, chatOut: 50 };
      expect((await boss<AiPriceSettings>('PUT', at, { prices, limits: { total: 1000, perPerson: 5 } })).body).toMatchObject({ prices, limits: { perPerson: 5 }, changedBy: 'Boss' });
      expect(await spend()).toBeCloseTo(old * 2, 8);
      const { body: me } = await boss<Me>('GET', '/me');
      await db.insert(modelCalls).values({ userId: me.id, capability: 'chat', model: 'm', attempt: 1, status: 'ok', latencyMs: 1, costInr: 6 });
      const guard = () => app.get(RunService).guard(me.id);
      await expect(guard()).rejects.toMatchObject({ status: 429 });
      await boss('PUT', at, { prices, limits: { total: 1000, perPerson: 50 } });
      await expect(guard()).resolves.toBeUndefined();
      await boss('PUT', at, { prices, limits: { total: 1, perPerson: 50 } });
      await expect(guard()).rejects.toMatchObject({ status: 503 });
      // A server that starts again reads what was saved.
      const again = new PriceService(db, app.get(CONFIG));
      await again.onModuleInit();
      expect([again.prices.chatIn, again.limits.total]).toEqual([20, 1]);
    } finally {
      await boss('PUT', at, before.start);
    }
  });
  it('are different for each institute, and one at its limit does not stop another', async () => {
    const boss = await login('boss@example.com');
    const [a, b] = [await institute(boss), await institute(boss)];
    const [sa, sb] = [await student(a.admin), await student(b.admin)];
    const edit = (id: string, body: object) => boss<InstituteRow>('PATCH', `/super/institutes/${id}`, body);
    expect((await edit(a.id, { margin: 40, aiLimit: 10 })).body).toMatchObject({ margin: 40, aiLimit: 10, monthInr: 0 });
    expect((await edit(b.id, { margin: 15 })).body).toMatchObject({ margin: 15, aiLimit: null });
    const call = (userId: string, createdAt?: Date) => db.insert(modelCalls).values({ userId, capability: 'chat', model: 'm', attempt: 1, status: 'ok', latencyMs: 1, costInr: 11, ...(createdAt && { createdAt }) });
    const guard = (id: string) => app.get(RunService).guard(id);
    // Last month does not count.
    await call(sa.id, new Date(Date.now() - 40 * 864e5));
    await expect(guard(sa.id)).resolves.toBeUndefined();
    await call(sa.id);
    await call(sb.id);
    await expect(guard(sa.id)).rejects.toMatchObject({ status: 429, message: expect.stringContaining('Your institute') });
    await expect(guard(sb.id)).resolves.toBeUndefined();
    const { body: at } = await boss<InstituteDetail>('GET', `/super/institutes/${a.id}`);
    expect(at.institute).toMatchObject({ monthInr: 11, costInr: 22 });
    expect(at.activity.map((x) => x.action)).toContain('Changed the AI price or limit');
    expect((await edit(a.id, { aiLimit: null })).body.aiLimit).toBeNull();
    await expect(guard(sa.id)).resolves.toBeUndefined();
    expect((await edit(a.id, { margin: -1 })).status).toBe(400);
  });
  it('refuse figures that make no sense, and everyone else', async () => {
    const boss = await login('boss@example.com');
    for (const bad of [{ prices: { ...AI_PRICES, page: -1 } }, { prices: { ...AI_PRICES, gst: 101 } }, { prices: { ...AI_PRICES, page: null } }, { limits: { total: 0, perPerson: 50 } }, { more: 1 }]) expect((await boss('PUT', at, { prices: AI_PRICES, limits: { total: 600, perPerson: 50 }, ...bad })).status).toBe(400);
    const { admin } = await institute(boss);
    for (const b of [admin, await student(admin)]) expect((await b('PUT', at, { prices: AI_PRICES, limits: { total: 600, perPerson: 50 } })).status).toBe(403);
  });
});
