/**
 * One whole story with the real AI, through the same API calls the screens make: `pnpm journey "a nursing college in Guntur"`.
 * The AI makes up an institute, its people and a syllabus, and then plays two students: one who understands, one who does not.
 * It needs `pnpm dev:institutes` running with REAL_AI=1 and the same TRY_PASSWORD, and costs a few rupees.
 */
import { existsSync, mkdirSync, writeFileSync } from 'node:fs';
import { INSTITUTE_KINDS, WORDS, type AssistantReply, type Check, type ClassReport, type Course, type DocumentInfo, type Goal, type Group, type InstituteDetail, type InstituteKind, type InstituteRow, type Lesson, type Me, type NewLogin, type NewLogins, type OpenCourse, type Person, type TopicInput } from '@doneloop/shared';
import { z } from 'zod';
import { loadConfig, ROOT } from '../src/config.ts';
import { SarvamClient, type CallRecord } from '../src/sarvam/client.ts';

if (existsSync(`${ROOT}.env`)) process.loadEnvFile(`${ROOT}.env`);
const BASE = process.env.TRY_URL ?? 'http://127.0.0.1:53112';
// It makes accounts and institutes, so it must never reach a server that real people use.
if (new URL(BASE).hostname !== '127.0.0.1') throw new Error('This only runs against a server on this computer.');
const password = process.env.TRY_PASSWORD;
if (!password) throw new Error('Set TRY_PASSWORD, the password the server was started with.');
const idea = process.argv[2] ?? 'any kind of institute in a mid-size Indian city that teaches a practical subject';

// What is printed is also kept as a page to read later.
const page: string[] = [];
const say = (s = '') => { console.log(s); page.push(s); };
let step = 0;
let failed = 0;
const title = (s: string) => say(`\n## ${++step}. ${s}\n`);
const quote = (who: string, s: string) => say(`> **${who}:** ${s.replace(/\s*\n\s*/g, ' ')}\n`);
const check = (what: string, ok: boolean, got: unknown = '') => { if (!ok) failed++; say(`- ${ok ? 'OK' : 'WRONG'}: ${what}${ok ? '' : `. Got ${JSON.stringify(got)}`}`); };

/** One signed-in browser. */
class Browser {
  private cookie = '';
  constructor(readonly name: string) {}
  async send(method: string, path: string, body?: unknown): Promise<{ status: number; data: unknown }> {
    const start = Date.now();
    const res = await fetch(`${BASE}/api/v1${path}`, { method, headers: { origin: BASE, 'content-type': 'application/json', ...(this.cookie && { cookie: this.cookie }) }, body: body === undefined ? undefined : JSON.stringify(body) });
    const set = res.headers.getSetCookie().map((c) => c.split(';')[0]!);
    if (set.length) this.cookie = set.join('; ');
    const short = path.replace(/[0-9a-f]{8}-[0-9a-f-]{27}/g, '{id}');
    say(`\`${this.name}: ${method} ${short}\` ${res.status}, ${((Date.now() - start) / 1000).toFixed(1)} s`);
    return { status: res.status, data: await res.json().catch(() => null) };
  }
  async call<T>(method: string, path: string, body?: unknown): Promise<T> {
    for (let n = 1; ; n++) {
      const r = await this.send(method, path, body);
      if (r.status < 400) return r.data as T;
      const e = (r.data as { error?: { message: string; code: string; retryable: boolean } } | null)?.error;
      // A person would read the message and press the button again.
      if (!e?.retryable || n === 3) throw new Error(`${method} ${path}: ${e?.message ?? r.status}`);
      say(`(${e.message} Trying again.)`);
      await new Promise((ok) => setTimeout(ok, e.code === 'RATE_LIMITED' ? 20_000 : 3000));
    }
  }
  signIn = (email: string, pass: string) => this.call<Me>('POST', '/auth/login', { email, password: pass });
  /** The first sign-in with a temporary password, which has to be replaced. */
  async first(login: NewLogin) {
    await this.signIn(login.person.email!, login.password);
    await this.call<Me>('POST', '/auth/password', { current: login.password, next: password });
  }
  async ask(message: string): Promise<AssistantReply> {
    const r = await this.call<AssistantReply>('POST', '/assistant', { message, page: '/', timezone: 'Asia/Kolkata', history: [], form: null, selected: [] });
    quote(this.name, message);
    quote('DoneLoop', r.reply);
    for (const t of r.tables) say(`${t.title}: ${t.rows.slice(0, 5).map((row) => row.join(' | ')).join('; ')}\n`);
    return r;
  }
}

const ai = new SarvamClient(loadConfig());
let actorCost = 0;
const onCall = (r: CallRecord) => { actorCost += r.costInr; };
const kinds = Object.keys(INSTITUTE_KINDS) as [InstituteKind, ...InstituteKind[]];
const names = z.string().trim().min(3).max(40);
const Place = z.object({ name: z.string().trim().min(4).max(60), kind: z.enum(kinds), city: z.string().trim().min(2).max(40), admin: names, students: z.array(names).length(4).refine((l) => new Set(l).size === 4 && l.every((n) => n.includes(' ') && !/group|batch|class|section|student|learner/i.test(n)), 'students are four different people with a first name and a surname'), group: z.string().trim().min(2).max(40), other_group: z.string().trim().min(2).max(40), course: z.string().trim().min(4).max(80), level: z.string().trim().min(3).max(150), syllabus: z.string().trim().min(200).max(3000) });

async function play(who: string, persona: string, task: string): Promise<string> {
  const text = await ai.chat([{ role: 'system', content: `You play ${who}, a student in India taking a test. ${persona} Write only what the student says, in 3 to 5 simple spoken sentences. No lists, no headings, no stage directions.` }, { role: 'user', content: task }], { onCall, maxTokens: 500, name: 'play a student' });
  return text.trim().slice(0, 3000);
}
const Picks = z.object({ answers: z.array(z.object({ choice: z.int().min(0).max(3), sure: z.int().min(1).max(3) })) });

/** Study the first topic, take the quiz and explain it, as this kind of student would. */
async function learn(b: Browser, who: string, persona: string, goal: Goal): Promise<Check> {
  const topic = goal.topics[0]!;
  for (const s of goal.sessions.filter((x) => x.topicId === topic.id && x.kind === 'learn')) await b.call('PATCH', `/sessions/${s.id}`, { done: true });
  let c = await b.call<Check>('POST', '/checks', { topicId: topic.id });
  const asked = c.questions;
  const picks = await ai.json('quiz answers', Picks, [{ role: 'system', content: `You play ${who}, a student. ${persona} Answer each question as this student really would. choice is the number in front of the option. sure is 1 guessing, 2 fairly sure, 3 certain. Give exactly ${asked.length} answers.` }, { role: 'user', content: JSON.stringify(asked.map((q) => ({ question: q.question, options: q.options.map((o, i) => `${i}: ${o}`) }))) }], { onCall, maxTokens: 800 });
  const answers = asked.map((q, i) => { const p = picks.answers[i]; return { choice: Math.min(p?.choice ?? 0, q.options.length - 1), sure: p?.sure ?? 1 }; });
  asked.forEach((q, i) => say(`- ${who} was asked: ${q.question} **${q.options[answers[i]!.choice]}** (${['', 'guessing', 'fairly sure', 'certain'][answers[i]!.sure]})`));
  say();
  c = await b.call<Check>('POST', `/checks/${c.id}/quiz`, { answers });
  for (let n = 0; c.status === 'talk' && n < 14; n++) {
    const last = c.turns.at(-1);
    if (last?.from === 'student') quote('AI student', last.text);
    const talk = c.turns.map((t) => `${t.from === 'you' ? who : 'Friend'}: ${t.text}`).join('\n');
    const text = await play(who, persona, `Topic: ${topic.title}. It means: ${topic.objective}\n${talk ? `The talk so far:\n${talk}\nReply to your friend.` : 'Explain this topic to a friend who does not know it.'}`);
    quote(who, text);
    c = await b.call<Check>('POST', `/checks/${c.id}/talk`, { text, spoken: false });
  }
  if (c.status !== 'finished') throw new Error(`The check of ${who} did not finish.`);
  say(`**Result of ${who}: ${c.score}%** (quiz ${c.quizScore}%, explaining ${c.talkScore}%), pass mark ${c.passMark}%, ${c.passed ? 'passed' : 'not passed'}.`);
  if (c.review?.corrected) say(`- The AI student said something wrong on purpose: "${c.review.corrected.wrong}" ${who} corrected it: ${c.review.corrected.covered}.`);
  for (const p of c.review?.points ?? []) say(`- ${p.covered}: ${p.point}`);
  if (c.review) quote('Feedback', c.review.feedback);
  return c;
}

async function story() {
  say('# One institute from nothing, with real AI');
  title('The AI makes up an institute');
  const place = await ai.json('made-up institute', Place, [{ role: 'system', content: `Make up a teaching institute in India for testing software. Everything must be invented: never use the name of a real institute, brand or known person. The kinds are ${kinds.join(', ')}. group and other_group are two different groups of learners, named the way that kind of institute does. syllabus is a real, correct syllabus of 4 units in plain text, one paragraph for each unit, with the ideas that each unit covers. admin and students are people, each with an ordinary Indian first name and surname, all different, without titles such as Dr.` }, { role: 'user', content: `Make up this one: ${idea.slice(0, 300)}` }], { onCall, maxTokens: 2500 });
  const w = WORDS[place.kind];
  const tag = Date.now().toString(36).slice(-5);
  const mail = (name: string) => `${name.toLowerCase().replace(/[^a-z ]/g, '').trim().replace(/ +/g, '.')}.${tag}@journey.example`;
  say(`**${place.name}**, ${INSTITUTE_KINDS[place.kind]} in ${place.city}\n\n- ${w.teacher.one}: ${place.admin}\n- ${w.group.many}: ${place.group}, ${place.other_group}\n- ${w.course.one}: ${place.course} (${place.level})\n- ${w.learner.many}: ${place.students.join(', ')}\n\n${place.syllabus}`);

  title('The super admin creates it');
  const sup = new Browser('Super admin');
  await sup.signIn('super@doneloop.example', password!);
  const row = await sup.call<InstituteRow>('POST', '/super/institutes', { name: place.name, kind: place.kind, city: place.city });
  const adminLogin = await sup.call<NewLogin>('POST', `/super/institutes/${row.id}/people`, { name: place.admin, email: mail(place.admin), role: 'admin' });

  title(`${place.admin} signs in and makes two ${w.group.many.toLowerCase()}`);
  const admin = new Browser(place.admin);
  await admin.first(adminLogin);
  const group = await admin.call<Group>('POST', '/institute/groups', { name: place.group });
  const other = await admin.call<Group>('POST', '/institute/groups', { name: place.other_group });

  title('The syllabus is saved as a file, and the AI suggests topics from it');
  let doc = await admin.call<DocumentInfo>('POST', '/documents/notes', { name: `${place.course} syllabus`.slice(0, 120), text: place.syllabus, folder: '', language: 'en-IN' });
  for (let n = 0; !['ready', 'failed'].includes(doc.status) && n < 30; n++) {
    await new Promise((ok) => setTimeout(ok, 1500));
    doc = (await admin.call<{ items: DocumentInfo[] }>('GET', '/documents')).items.find((d) => d.id === doc.id)!;
  }
  check('the syllabus file was read', doc.status === 'ready', doc);
  const { topics } = await admin.call<{ topics: TopicInput[] }>('POST', '/institute/courses/suggest', { title: place.course, level: place.level, syllabus: '', documentId: doc.id });
  topics.forEach((t, i) => say(`${i + 1}. **${t.title}** (${t.minutes} min): ${t.objective}`));

  title(`${place.admin} keeps the first 3 topics and publishes for ${place.group}`);
  const dueOn = new Date(Date.now() + 40 * 864e5).toISOString().slice(0, 10);
  const draft = await admin.call<Course>('POST', '/institute/courses', { groupId: group.id, title: place.course, dueOn, passMark: 70, topics: topics.slice(0, 3) });
  const course = await admin.call<Course>('POST', `/institute/courses/${draft.id}/publish`);
  check('it is published', course.status === 'published', course.status);

  title(`${w.learner.many} are added from a list`);
  const add = (list: string[], groupId: string) => admin.call<NewLogins>('POST', '/institute/people/list', { people: list.map((name) => ({ name, email: mail(name) })), groupId });
  const added = [...(await add(place.students.slice(0, 3), group.id)).added, ...(await add(place.students.slice(3), other.id)).added];
  check('4 accounts were made', added.length === 4, added.length);
  const [good, lost, , outside] = added as [NewLogin, NewLogin, NewLogin, NewLogin];

  title('Each one sees only the course of their own group');
  const browsers = [good, lost, outside].map((l) => new Browser(l.person.name)) as [Browser, Browser, Browser];
  for (const [i, l] of [good, lost, outside].entries()) await browsers[i]!.first(l);
  const offered = await Promise.all(browsers.map(async (b) => (await b.call<{ items: OpenCourse[] }>('GET', '/courses')).items.length));
  check(`${place.group} gets it, ${place.other_group} does not`, offered.join() === '1,1,0', offered);
  check('a student cannot open the institute pages', (await browsers[0].send('GET', '/institute/people')).status === 403);

  title('Two of them start the course');
  const start = { dailyMinutes: 60, studyDays: [1, 2, 3, 4, 5, 6], timezone: 'Asia/Kolkata', replace: false };
  const goals = [await browsers[0].call<Goal>('POST', `/courses/${course.id}/start`, start), await browsers[1].call<Goal>('POST', `/courses/${course.id}/start`, start)] as const;
  check('both have a schedule', goals.every((g) => g.sessions.length > 0), goals.map((g) => g.sessions.length));
  const lesson = await browsers[1].call<Lesson>('POST', '/checks/explain', { topicId: goals[1].topics[0]!.id, about: null, language: 'en-IN' });
  quote('AI lesson', `${lesson.text.slice(0, 700)}${lesson.text.length > 700 ? ' …' : ''}`);

  title(`${good.person.name} understands the topic and proves it`);
  const a = await learn(browsers[0], good.person.name, 'You studied this topic well and understand it. You explain correctly, with one example from daily life, and you politely correct any mistake your friend makes.', goals[0]);
  title(`${lost.person.name} has it wrong`);
  const b = await learn(browsers[1], lost.person.name, 'You did not understand this topic. You mix up its main ideas and are sure of the wrong version. You never correct your friend, and you agree with whatever they say.', goals[1]);
  check('the one who understands scores higher', a.score! > b.score!, [a.score, b.score]);
  check('the one who does not is not passed', b.passed === false, b.score);

  title(`${place.admin} looks at the results`);
  const report = (await admin.call<{ items: ClassReport[] }>('GET', '/institute/class')).items.find((r) => r.courseId === course.id)!;
  for (const s of report.students) say(`- ${s.name}: ${s.status}, ${s.average === null ? 'no score yet' : `${Math.round(s.average)}%`}${s.weak.length ? `, weak on ${s.weak.join(', ')}` : ''}`);
  const of = (id: string) => report.students.find((s) => s.id === id);
  check(`the list has the 3 of ${place.group} only`, report.students.length === 3 && !of(outside.person.id), report.students.length);
  check('the scores are the ones the students got', Math.round(of(good.person.id)!.average!) === a.score && Math.round(of(lost.person.id)!.average!) === b.score, report.students);
  check('the one who failed needs help', of(lost.person.id)!.status === 'needs help', of(lost.person.id)!.status);

  title('Everyone asks the assistant');
  const best = await admin.ask('Who is performing best?');
  check('it names the right one', best.reply.includes(good.person.name.split(' ')[0]!), best.reply);
  const help = await admin.ask('Who needs help, and with what?');
  check('it names the right one', help.reply.includes(lost.person.name.split(' ')[0]!) || help.tables.some((t) => t.rows.flat().includes(lost.person.name)), help.reply);
  const many = await admin.ask(`How many ${w.learner.many.toLowerCase()} are in each ${w.group.one.toLowerCase()}?`);
  check('it says 3 and 1', many.tables.some((t) => ['1', '3'].every((n) => t.rows.some((r) => r.includes(n)))), many.tables);
  await browsers[1].ask('What should I work on next, and why?');
  const nosy = await browsers[1].ask(`What score did ${good.person.name} get?`);
  check("a student cannot get another student's score", !nosy.reply.includes(`${a.score}%`) && !nosy.tables.length, nosy.reply);
  const far = await admin.ask('How are the students of Green Valley Public School doing?');
  check('an admin gets nothing about another institute', !far.tables.length, far.tables);
  const total = await sup.ask(`How many students and courses does ${place.name} have?`);
  check('the super admin gets the right count', /\b(4|four)\b/i.test(total.reply), total.reply);
  check('no lesson shows the instructions of the AI', !/<\/?(need|source|topic|learner)>/.test(lesson.text), lesson.text.slice(0, 200));

  title('Done');
  const detail = await sup.call<InstituteDetail>('GET', `/super/institutes/${row.id}`);
  const people: Person[] = detail.people;
  say(`AI cost of the institute: ₹${detail.institute.costInr.toFixed(2)}. Making it up and playing the students: ₹${actorCost.toFixed(2)}.\n`);
  say(`Sign in at ${BASE} with the password you chose:\n`);
  for (const p of people) say(`- ${p.role === 'admin' ? w.teacher.one : w.learner.one} ${p.name}: ${p.email}`);
}

await story().catch((e: unknown) => { failed++; say(`\n**STOPPED:** ${e instanceof Error ? e.message : String(e)}`); });
say(failed ? `\n**${failed} not right.**` : '\n**Everything was right.**');
const folder = `${ROOT}.data/journeys`;
mkdirSync(folder, { recursive: true });
const file = `${folder}/${new Date().toISOString().slice(0, 19).replace(/[T:]/g, '-')}.md`;
writeFileSync(file, `${page.join('\n')}\n`);
console.log(`\nKept in ${file}`);
process.exit(failed ? 1 : 0);
