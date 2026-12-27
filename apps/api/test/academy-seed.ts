/**
 * Gives the academy a past: study done, checks taken and scores. Only this part writes to the database, and the server must be stopped.
 * The questions come from the real AI, once for each topic. The made-up answers are marked by the ordinary scoring code.
 */
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { and, asc, eq, inArray, sql } from 'drizzle-orm';
import { writeLong } from '../src/checks/examiner.ts';
import { fromTalk } from '../src/checks/checks.ts';
import { gaps, quizScore, talkScore, total } from '../src/checks/score.ts';
import { loadConfig, ROOT } from '../src/config.ts';
import { openDb } from '../src/db/db.ts';
import { activity, checks, concepts, courseConcepts, courses, courseTopics, evidence, goals, institutes, schedules, studySessions, topics, users, type KeyedQuestion } from '../src/db/schema.ts';
import { todayIn } from '../src/goals/goals.ts';
import { addDays } from '../src/goals/scheduler.ts';
import { fromQuiz } from '../src/learner/learner.ts';
import { SarvamClient } from '../src/sarvam/client.ts';
import { ACADEMY } from './academy-content.ts';

const [dataDir, bankFile] = process.argv.slice(2);
if (!dataDir?.includes('academy') || !bankFile) throw new Error('Give the academy data folder and a file for the questions.');
if (existsSync(`${ROOT}.env`)) process.loadEnvFile(`${ROOT}.env`);
const { db, close } = await openDb({ NODE_ENV: 'test', DATABASE_URL: undefined, DATA_DIR: dataDir });
const today = todayIn('Asia/Kolkata');
function dice(seed: string) {
  let a = 2166136261;
  for (const c of seed) a = Math.imul(a ^ c.charCodeAt(0), 16777619);
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
const at = (day: string, hour: number) => new Date(Math.min(Date.now() - 60_000, Date.parse(`${day}T00:00:00+05:30`) + hour * 36e5));

const [inst] = await db.select().from(institutes).where(eq(institutes.name, ACADEMY.name));
if (!inst) throw new Error('Build the academy first.');
const set = await db.select().from(courses).where(eq(courses.instituteId, inst.id));
const list = await db.select().from(courseTopics).where(eq(courseTopics.instituteId, inst.id)).orderBy(asc(courseTopics.position));
const ideas = await db.select().from(courseConcepts).where(eq(courseConcepts.instituteId, inst.id)).orderBy(asc(courseConcepts.position));

// Real questions, ten for each topic. Kept in a file, so a second run costs nothing.
const bank: Record<string, KeyedQuestion[]> = existsSync(bankFile) ? JSON.parse(readFileSync(bankFile, 'utf8')) : {};
const ai = new SarvamClient(loadConfig());
let cost = 0;
const todo = list.filter((t) => !bank[t.id]);
await Promise.all(Array.from({ length: 3 }, async () => {
  for (let t = todo.shift(); t; t = todo.shift()) {
    const own = ideas.filter((k) => k.courseTopicId === t!.id).map((k) => ({ id: k.id, idea: k.idea, weak: false }));
    const subject = { title: t.title, objective: t.objective, goal: set.find((c) => c.id === t!.courseId)!.title };
    for (let n = 1; !bank[t.id]; n++) {
      try {
        bank[t.id] = (await writeLong(ai, subject, [], [], { onCall: (r) => { cost += r.costInr; } }, 10, own)).questions;
        writeFileSync(bankFile, JSON.stringify(bank, null, 1));
      } catch (e) {
        if (n === 4) throw e;
        await new Promise((ok) => setTimeout(ok, 6000 * n));
      }
    }
  }
}));
console.log(`Questions: ${Object.values(bank).flat().length} for ${Object.keys(bank).length} topics, AI cost of this run ₹${cost.toFixed(2)}`);

const begun = addDays(today, -21);
const plans = await db.select({ g: goals, name: users.displayName }).from(goals).innerJoin(users, eq(users.id, goals.userId)).where(and(eq(users.instituteId, inst.id), eq(goals.status, 'active'))).orderBy(asc(users.displayName));
if ((await db.select({ id: checks.id }).from(checks).where(inArray(checks.userId, plans.map((p) => p.g.userId))).limit(1)).length) throw new Error('The academy already has results.');
// Some ideas are hard for the whole class. That is what an admin has to be able to find.
const hard = new Map(ideas.map((k) => [k.id, dice(`hard ${k.name}`)() < 0.16 ? 0.5 : 1]));
let taken = 0;
await db.transaction(async (tx) => {
  await tx.update(institutes).set({ createdAt: at(begun, 9) }).where(eq(institutes.id, inst.id));
  await tx.update(courses).set({ createdAt: at(addDays(begun, 1), 12) }).where(eq(courses.instituteId, inst.id));
  await tx.update(activity).set({ createdAt: sql`${activity.createdAt} - interval '20 days'` }).where(eq(activity.instituteId, inst.id));
  await tx.update(users).set({ createdAt: at(begun, 11) }).where(eq(users.instituteId, inst.id));
  for (const { g, name } of plans) {
    const roll = dice(name);
    const skill = 0.62 + roll() * 0.38;
    const steady = 0.6 + roll() * 0.4;
    const back = 9 + Math.floor(roll() * 10);
    // One in eight stopped coming about a week ago.
    const until = roll() < 0.12 ? addDays(today, -7) : today;
    const start = addDays(today, -back);
    await tx.update(goals).set({ createdAt: at(start, 9) }).where(eq(goals.id, g.id));
    const [s] = await tx.select().from(schedules).where(and(eq(schedules.goalId, g.id), eq(schedules.status, 'active')));
    await tx.update(schedules).set({ createdAt: at(start, 9) }).where(eq(schedules.id, s!.id));
    const own = await tx.select().from(topics).where(eq(topics.goalId, g.id)).orderBy(asc(topics.position));
    const mine = await tx.select().from(concepts).where(inArray(concepts.topicId, own.map((t) => t.id))).orderBy(asc(concepts.position));
    const sessions = await tx.select().from(studySessions).where(eq(studySessions.scheduleId, s!.id)).orderBy(asc(studySessions.ordinal));
    let latest = start;
    const done = [];
    for (const x of sessions) {
      const day = addDays(x.day, -back);
      const did = day <= until && (day < today || roll() < 0.4) && roll() < steady;
      if (did && day > latest) latest = day;
      await tx.update(studySessions).set({ day, done: did, doneOn: did ? day : null }).where(eq(studySessions.id, x.id));
      done.push({ ...x, day, done: did });
    }
    for (const t of own) {
      const learn = done.filter((x) => x.topicId === t.id && x.kind === 'learn');
      const time = learn.filter((x) => x.done);
      if (!learn.length || time.length < learn.length * 0.5) continue;
      const theirs = mine.filter((k) => k.topicId === t.id);
      const copy = new Map(theirs.map((k) => [k.courseConceptId!, k]));
      let day = time.at(-1)!.day;
      for (let n = 0; n < 3 && day <= until; n++) {
        const knows = new Map(theirs.map((k) => [k.id, roll() < Math.min(0.98, skill * hard.get(k.courseConceptId!)! + n * 0.3)]));
        const questions = bank[t.courseTopicId!]!.map((q) => ({ ...q, conceptId: q.conceptId && copy.get(q.conceptId)?.id }));
        const answers = questions.map((q) => {
          const knew = q.conceptId ? knows.get(q.conceptId)! : roll() < skill;
          const right = knew ? roll() < 0.94 : roll() < 0.2;
          // The same wrong option each time, as a class with the same wrong idea would choose.
          const wrong = (q.correct + 1 + Math.floor(dice(q.question)() * 3)) % 4;
          return { choice: right ? q.correct : wrong, sure: (right ? (knew ? (roll() < 0.75 ? 3 : 2) : 1) : roll() < 0.5 ? 3 : 2) as 1 | 2 | 3 };
        });
        const points = theirs.map((k) => {
          const covered = knows.get(k.id) ? (roll() < 0.85 ? 'yes' as const : 'partly' as const) : roll() < 0.35 ? 'partly' as const : 'no' as const;
          return { point: k.idea, covered, quote: covered === 'no' ? null : k.idea.split(' ').slice(0, 7).join(' ') };
        });
        const results = { points, feedback: 'Made-up result of a made-up learner.' };
        const [quiz, talk] = [quizScore(questions, answers), talkScore(results)];
        const score = total(quiz, talk);
        const id = crypto.randomUUID() as string;
        const createdAt = at(day, 17 + roll() * 3);
        await tx.insert(checks).values({ id, userId: g.userId, topicId: t.id, status: 'finished', passMark: g.passMark, questions, answers, points: points.map((p) => p.point), conceptIds: theirs.map((k) => k.id), results, quizScore: quiz, talkScore: talk, score, passed: score >= g.passMark, gaps: gaps(questions, answers, results), turns: [{ from: 'you', text: points.filter((p) => p.covered !== 'no').map((p) => p.point).join(' ') || 'I am not sure how to explain this yet.', spoken: false }], finishedOn: day, createdAt });
        const rows = [...fromQuiz(questions, answers, 'quiz'), ...fromTalk({ conceptIds: theirs.map((k) => k.id), twist: null }, results)].flatMap(({ conceptId, ...r }) => (conceptId ? [{ userId: g.userId, attemptId: id, day, createdAt, conceptId, ...r }] : []));
        if (rows.length) await tx.insert(evidence).values(rows);
        taken++;
        if (day > latest) latest = day;
        if (score >= g.passMark || roll() < 0.2) break;
        day = addDays(day, 1 + Math.floor(roll() * 2));
      }
    }
    await tx.update(users).set({ lastActiveAt: at(latest, 19) }).where(eq(users.id, g.userId));
  }
});
console.log(`${plans.length} learners now have a past, with ${taken} finished checks.`);
await close();
process.exit(0);
