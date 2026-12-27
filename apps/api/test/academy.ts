/**
 * Builds a whole training institute through the same API calls the screens make: 5 programs, 5 admins, 65 learners who each pick one program.
 * It needs `pnpm dev:institutes` running with REAL_AI=1, TRY_DATA and the same TRY_PASSWORD. Nothing here touches the database.
 */
import { writeFileSync } from 'node:fs';
import type { Course, DocumentInfo, Goal, Group, InstituteDetail, InstituteRow, NewLogin, NewLogins, OpenCourse, TopicInput } from '@doneloop/shared';
import { ABSENT, ACADEMY, BATCHES, LEARNERS, mail, picks, PROGRAMS } from './academy-content.ts';

const BASE = process.env.TRY_URL ?? 'http://127.0.0.1:53114';
if (new URL(BASE).hostname !== '127.0.0.1') throw new Error('This only runs against a server on this computer.');
const password = process.env.TRY_PASSWORD;
if (!password) throw new Error('Set TRY_PASSWORD.');
let calls = 0;
export class Browser {
  cookie = '';
  async send(method: string, path: string, body?: unknown): Promise<{ status: number; data: unknown }> {
    calls++;
    const res = await fetch(`${BASE}/api/v1${path}`, { method, headers: { origin: BASE, 'content-type': 'application/json', ...(this.cookie && { cookie: this.cookie }) }, body: body === undefined ? undefined : JSON.stringify(body) });
    const set = res.headers.getSetCookie().map((c) => c.split(';')[0]!);
    if (set.length) this.cookie = set.join('; ');
    return { status: res.status, data: await res.json().catch(() => null) };
  }
  async call<T>(method: string, path: string, body?: unknown): Promise<T> {
    for (let n = 1; ; n++) {
      const r = await this.send(method, path, body);
      if (r.status < 400) return r.data as T;
      const e = (r.data as { error?: { message: string; retryable: boolean } } | null)?.error;
      if (!e?.retryable || n === 4) throw new Error(`${method} ${path}: ${r.status} ${e?.message}`);
      console.log(`  (${path.slice(0, 40)}: ${e.message} Trying again.)`);
      await new Promise((ok) => setTimeout(ok, 5000 * n));
    }
  }
  async first(l: NewLogin) {
    await this.call('POST', '/auth/login', { email: l.person.email, password: l.password });
    await this.call('POST', '/auth/password', { current: l.password, next: password });
  }
}
async function each<T, R>(list: T[], many: number, work: (t: T, i: number) => Promise<R>): Promise<R[]> {
  const out: R[] = [];
  let at = 0;
  await Promise.all(Array.from({ length: many }, async () => { while (at < list.length) { const i = at++; out[i] = await work(list[i]!, i); } }));
  return out;
}
const day = (n: number) => new Date(Date.now() + n * 864e5).toISOString().slice(0, 10);
let bad = 0;
const check = (what: string, ok: boolean, got: unknown = '') => { if (!ok) bad++; console.log(`${ok ? 'OK   ' : 'WRONG'} ${what}${ok ? '' : `: ${JSON.stringify(got)}`}`); };
const began = Date.now();
const lap = (s: string) => console.log(`\n[${((Date.now() - began) / 1000).toFixed(0)} s] ${s}`);

lap('The super admin makes the institute and 5 admins');
const sup = new Browser();
await sup.call('POST', '/auth/login', { email: 'super@doneloop.example', password });
const place = await sup.call<InstituteRow>('POST', '/super/institutes', ACADEMY);
const logins = await each(PROGRAMS, 5, (p) => sup.call<NewLogin>('POST', `/super/institutes/${place.id}/people`, { name: p.admin, email: mail(p.admin), role: 'admin' }));
const admins = await each(logins, 5, async (l) => { const b = new Browser(); await b.first(l); return b; });

lap('The first admin makes the batches and adds the learners from a list');
const batches = await each([...BATCHES], 1, (name) => admins[0]!.call<Group>('POST', '/institute/groups', { name }));
const people = LEARNERS.map((name, i) => ({ name, email: mail(name), batch: i % 3 }));
const added = (await each(batches, 1, async (g, n) => (await admins[0]!.call<NewLogins>('POST', '/institute/people/list', { people: people.filter((p) => p.batch === n).map(({ name, email }) => ({ name, email })), groupId: g.id })).added)).flat();
check('65 learners have an account', added.length === 65, added.length);

lap('Each admin saves a syllabus, lets the AI suggest topics, and publishes the program');
const courses = await each(PROGRAMS, 3, async (p, n) => {
  const b = admins[n]!;
  let doc = await b.call<DocumentInfo>('POST', '/documents/notes', { name: `${p.title} syllabus`, text: p.syllabus, folder: 'Syllabus', language: 'en-IN' });
  for (let k = 0; !['ready', 'failed'].includes(doc.status) && k < 40; k++) {
    await new Promise((ok) => setTimeout(ok, 1000));
    doc = (await b.call<{ items: DocumentInfo[] }>('GET', '/documents')).items.find((d) => d.id === doc.id)!;
  }
  const { topics } = await b.call<{ topics: TopicInput[] }>('POST', '/institute/courses/suggest', { title: p.title, level: p.level, syllabus: '', documentId: doc.id });
  // An admin keeps a program short enough for six weeks.
  const kept = topics.slice(0, 7).map((t) => ({ ...t, minutes: Math.min(180, Math.max(90, t.minutes)), requires: t.requires.filter((r) => r < 7) }));
  const draft = await b.call<Course>('POST', '/institute/courses', { groupId: null, title: p.title, dueOn: day(45), passMark: 70, topics: kept });
  const c = await b.call<Course>('POST', `/institute/courses/${draft.id}/publish`);
  console.log(`  ${p.title}: ${c.topics.map((t) => t.title).join(' | ')} (AI suggested ${topics.length})`);
  return c;
});
check('5 programs are published', courses.every((c) => c.status === 'published'));

lap('Learners sign in, set a password and pick one program each');
const by = new Map(added.map((l) => [l.person.email!, l]));
let refused = 0;
let offered = 0;
await each(people, 6, async (p, i) => {
  if (ABSENT.has(i)) return;
  const b = new Browser();
  await b.first(by.get(p.email)!);
  const open = (await b.call<{ items: OpenCourse[] }>('GET', '/courses')).items;
  if (open.length === 5) offered++;
  const start = { dailyMinutes: [60, 90, 120][i % 3], studyDays: i % 2 ? [1, 2, 3, 4, 5] : [1, 2, 3, 4, 5, 6], timezone: 'Asia/Kolkata', replace: false };
  await b.call<Goal>('POST', `/courses/${courses[picks[i]!]!.id}/start`, start);
  // A second one is not possible while the first is open.
  if ((await b.send('POST', `/courses/${courses[(picks[i]! + 1) % 5]!.id}/start`, start)).status === 409) refused++;
});
const there = 65 - ABSENT.size;
check(`all ${there} saw the 5 programs`, offered === there, offered);
check(`all ${there} were refused a second program`, refused === there, refused);

lap('What the screens say now');
const list = (await admins[0]!.call<{ items: Course[] }>('GET', '/institute/courses')).items;
for (const p of PROGRAMS) console.log(`  ${p.title}: ${list.find((c) => c.title === p.title)?.started} started, taught by ${list.find((c) => c.title === p.title)?.teacher}`);
const detail = await sup.call<InstituteDetail>('GET', `/super/institutes/${place.id}`);
check('the super admin sees 5 admins, 65 learners, 5 programs', detail.institute.admins === 5 && detail.institute.students === 65 && detail.institute.courses === 5, detail.institute);
console.log(`AI cost ₹${detail.institute.costInr.toFixed(2)}, ${calls} API calls`);
if (process.argv[2]) writeFileSync(process.argv[2], JSON.stringify({ instituteId: place.id, courses }, null, 1));
lap(bad ? `${bad} WRONG` : 'Everything was right');
process.exit(bad ? 1 : 0);
