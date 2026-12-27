import { randomBytes } from 'node:crypto';
import { eq } from 'drizzle-orm';
import { fromTalk } from '../checks/checks.ts';
import { gaps, quizScore, talkScore, total } from '../checks/score.ts';
import type { Db } from '../db/db.ts';
import { activity, checks, concepts, courseConcepts, courses, courseTopics, evidence, goals, groups, institutes, schedules, studySessions, topics, users, type KeyedQuestion } from '../db/schema.ts';
import { todayIn } from '../goals/goals.ts';
import { addDays, plan } from '../goals/scheduler.ts';
import { fromQuiz } from '../learner/learner.ts';
import { joinToken } from './institutes.ts';
import { COURSES, DEMO_SCHOOL, FIRST, INSTITUTES, LAST, type Idea, type SeedInstitute, type SeedTopic } from './seed-content.ts';

const TIMEZONE = 'Asia/Kolkata';
const PASS_MARK = 70;
const START = 32;

/** The same words always give the same numbers, so every seeded class is the same each time. */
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

/** Two questions for each idea, with the usual mistake as one of the options. */
function paper(topic: SeedTopic, ids: string[], roll: () => number): KeyedQuestion[] {
  const [title, , , ideas] = topic;
  return ideas.flatMap(([name, idea, wrong], i) => [`Which statement about "${name}" is correct?`, `In ${title.toLowerCase()}, what is true about "${name}"?`].map((question, k): KeyedQuestion => {
    const others = ideas.filter((_, n) => n !== i).map((x) => x[2]);
    const correct = Math.floor(roll() * 4);
    const rest = k ? [wrong, others[1]!, others[0]!] : [wrong, others[0]!, others[1]!];
    return { about: name, question, options: [...rest.slice(0, correct), idea, ...rest.slice(correct)], correct, why: idea, citation: null, conceptId: ids[i]! };
  }));
}

/** One attempt, marked by the ordinary scoring code. `knows` is the chance of understanding each idea. */
function attempt(topic: SeedTopic, ids: string[], knows: number[], roll: () => number) {
  const questions = paper(topic, ids, roll);
  const got = knows.map((p) => roll() < p);
  const answers = questions.map((q, n) => {
    const i = Math.floor(n / 2);
    const right = got[i] ? roll() < 0.95 : roll() < 0.15;
    const wrong = q.options.indexOf(topic[3][i]![2]);
    const sure = right ? (got[i] ? (roll() < 0.8 ? 3 : 2) : 1) : roll() < 0.5 ? 3 : 2;
    return { choice: right ? q.correct : wrong, sure: sure as 1 | 2 | 3 };
  });
  const points = topic[3].map(([, idea]: Idea, i) => {
    const covered = got[i] ? (roll() < 0.85 ? ('yes' as const) : ('partly' as const)) : roll() < 0.4 ? ('partly' as const) : ('no' as const);
    return { point: idea, covered, quote: covered === 'no' ? null : idea.split(' ').slice(0, 6).join(' ') };
  });
  const [quiz, talk] = [quizScore(questions, answers), talkScore({ points })];
  const said = points.filter((p) => p.covered !== 'no').map((p) => p.point).join(' ') || 'I am not sure how to explain this yet.';
  const score = total(quiz, talk);
  const results = { points, feedback: score >= PASS_MARK ? 'You explained the main ideas clearly.' : 'Go over the ideas marked below, then explain the topic again.' };
  return { questions, answers, points: points.map((p) => p.point), conceptIds: ids, results, quizScore: quiz, talkScore: talk, score, passed: score >= PASS_MARK, gaps: gaps(questions, answers, { points }), turns: [{ from: 'you' as const, text: said, spoken: false }] };
}

/** With a visitor, it is one demo teacher's own copy: no password opens anyone in it. Returns the first admin. */
async function fill(db: Db, s: SeedInstitute, passwordHash: string | null, visitor = false): Promise<string> {
  const today = todayIn(TIMEZONE);
  const roll = dice(s.name);
  /** A time during that day, never in the future. */
  const at = (day: string, hour = 10 + roll() * 8) => new Date(Math.min(Date.now() - 60_000, Date.parse(`${day}T00:00:00+05:30`) + hour * 36e5));
  const last = addDays(today, -(s.quiet ?? 0));
  const begun = addDays(today, -START - 6);
  return db.transaction(async (tx) => {
    const [inst] = await tx.insert(institutes).values({ name: s.name, city: s.city, kind: s.kind, sample: true, visitor, paused: s.paused ?? false, joinToken: joinToken(), createdAt: at(begun, 9) }).returning({ id: institutes.id });
    const instituteId = inst!.id;
    const email = (name: string) => `${name.toLowerCase().replace(/[^a-z]+/g, '.')}@${s.domain}.example`;
    const base = { instituteId, managed: true, passwordHash, sample: visitor };
    const admins = await tx.insert(users).values(s.admins.map((displayName, i) => ({ ...base, role: 'admin' as const, displayName, email: visitor && !i ? null : email(displayName), createdAt: visitor ? new Date() : at(begun, 10), lastActiveAt: at(addDays(last, -i)) }))).returning({ id: users.id, name: users.displayName });
    const log = [{ instituteId, actor: 'Super admin', action: 'Created the institute', about: '', createdAt: at(begun, 9) }, ...admins.map((a) => ({ instituteId, actor: 'Super admin', action: 'Added an admin', about: a.name, createdAt: at(begun, 10) }))] as (typeof activity.$inferInsert)[];

    const made = [];
    for (const [n, key] of s.courses.entries()) {
      const c = COURSES[key];
      const teacher = admins[n % admins.length]!;
      const createdAt = at(addDays(begun, 2 + n), 12);
      const dueOn = addDays(today, 25 + 10 * n);
      const [group] = await tx.insert(groups).values({ instituteId, name: s.groups[n]!, createdAt: at(begun, 11) }).returning({ id: groups.id });
      const [row] = await tx.insert(courses).values({ instituteId, groupId: group!.id, teacherId: teacher.id, title: c.title, dueOn, passMark: PASS_MARK, status: 'published', createdAt }).returning({ id: courses.id });
      const list = await tx.insert(courseTopics).values(c.topics.map(([title, objective, minutes], position) => ({ instituteId, courseId: row!.id, position, title, objective, minutes, requires: position ? [position - 1] : [] }))).returning({ id: courseTopics.id });
      const ideas = await tx.insert(courseConcepts).values(c.topics.flatMap((t, k) => {
        const ids = t[3].map(() => crypto.randomUUID() as string);
        return t[3].map(([name, idea], position) => ({ id: ids[position]!, instituteId, courseTopicId: list[k]!.id, position, name, idea, requires: position ? [ids[position - 1]!] : [] }));
      })).returning();
      // Some ideas are hard for the whole class. That is what a teacher needs to see.
      const hard = c.topics.map((t) => t[3].map(() => (roll() < 0.22 ? 0.45 : 1)));
      made.push({ id: row!.id, groupId: group!.id, dueOn, content: c, topics: list, ideas, hard });
      log.push({ instituteId, actorId: teacher.id, actor: teacher.name, action: 'Published a course', about: c.title, createdAt });
    }

    const names = new Set<string>();
    for (let i = 0; names.size < s.students; i++) names.add(`${FIRST[(i * 7 + Math.floor(roll() * 5)) % FIRST.length]} ${LAST[Math.floor(roll() * LAST.length)]}`);
    log.push({ instituteId, actorId: admins[0]!.id, actor: admins[0]!.name, action: `Added ${s.students} students`, about: '', createdAt: at(addDays(begun, 3), 15) });
    for (const [n, displayName] of [...names].entries()) {
      // A visitor's domain is random, but every visitor should see the same figures.
      const mine = dice(`${visitor ? s.name : s.domain} ${displayName}`);
      const absent = mine() < 0.12;
      const skill = Math.min(0.97, Math.max(0.12, s.level + (mine() - 0.5) * 0.55));
      const steady = 0.45 + mine() * 0.55;
      const course = made[n % 5 < 3 ? 0 : 1]!;
      const start = addDays(today, -START + Math.floor(mine() * 12));
      const [u] = await tx.insert(users).values({ ...base, groupId: course.groupId, displayName, email: email(displayName), createdAt: at(addDays(begun, 3), 15) }).returning({ id: users.id });
      const userId = u!.id;
      if (absent) continue;

      const minutes = [60, 60, 90, 120][Math.floor(mine() * 4)]!;
      const studyDays = mine() < 0.5 ? [1, 2, 3, 4, 5, 6] : [1, 2, 3, 4, 5];
      const list = course.content.topics.map(([, , m], i) => ({ minutes: m, requires: i ? [i - 1] : [] }));
      const [g] = await tx.insert(goals).values({ userId, courseId: course.id, title: course.content.title, background: `A course of ${s.name}.`, dailyMinutes: minutes, studyDays, deadline: course.dueOn, timezone: TIMEZONE, passMark: PASS_MARK, status: 'active', createdAt: at(start, 9) }).returning({ id: goals.id });
      const goalId = g!.id;
      const own = await tx.insert(topics).values(course.content.topics.map(([title, objective, m], position) => ({ userId, goalId, courseTopicId: course.topics[position]!.id, position, title, objective, minutes: m, requires: list[position]!.requires }))).returning({ id: topics.id });
      const copy = new Map(course.ideas.map((k) => [k.id, crypto.randomUUID() as string]));
      const place = new Map(course.topics.map((t, i) => [t.id, i]));
      await tx.insert(concepts).values(course.ideas.map((k) => ({ id: copy.get(k.id)!, userId, topicId: own[place.get(k.courseTopicId)!]!.id, courseConceptId: k.id, position: k.position, name: k.name, idea: k.idea, requires: k.requires.map((r) => copy.get(r)!) })));

      const [v] = await tx.insert(schedules).values({ userId, goalId, version: 1, status: 'active', reason: `Started the course ${course.content.title}`, createdAt: at(start, 9) }).returning({ id: schedules.id });
      let latest = start;
      // A few students stopped coming some time ago.
      const until = mine() < 0.15 ? addDays(last, -9 - Math.floor(mine() * 8)) : last;
      const sessions = plan({ topics: list, dailyMinutes: minutes, studyDays, start }).map((p) => {
        const done = p.day <= until && (p.day < today || mine() < 0.5) && mine() < steady;
        if (done && p.day > latest) latest = p.day;
        return { ...p, done };
      });
      await tx.insert(studySessions).values(sessions.map((p, ordinal) => ({ userId, scheduleId: v!.id, topicId: own[p.topic]!.id, ordinal, kind: p.kind, day: p.day, minutes: p.minutes, done: p.done, doneOn: p.done ? p.day : null })));

      const taken: (typeof checks.$inferInsert)[] = [];
      const seen: (typeof evidence.$inferInsert)[] = [];
      for (const [t, topic] of course.content.topics.entries()) {
        const learn = sessions.filter((x) => x.topic === t && x.kind === 'learn');
        const time = learn.filter((x) => x.done);
        // Most of the topic has to be studied before its check.
        if (time.length < learn.length * 0.6) continue;
        const ids = course.ideas.filter((k) => k.courseTopicId === course.topics[t]!.id).sort((a, b) => a.position - b.position).map((k) => copy.get(k.id)!);
        let day = addDays(time.at(-1)!.day, 1);
        for (let turn = 0, better = 0; turn < 3 && day <= until; turn++, better += 0.2) {
          const a = attempt(topic, ids, course.hard[t]!.map((h) => Math.min(0.98, skill * h + better)), mine);
          const id = crypto.randomUUID() as string;
          const createdAt = at(day, 17 + mine() * 3);
          taken.push({ id, userId, topicId: own[t]!.id, status: 'finished', passMark: PASS_MARK, ...a, finishedOn: day, createdAt });
          seen.push(...[...fromQuiz(a.questions, a.answers, 'quiz'), ...fromTalk({ conceptIds: ids, twist: null }, a.results)].flatMap(({ conceptId, ...r }) => (conceptId ? [{ userId, attemptId: id, day, createdAt, conceptId, ...r }] : [])));
          if (day > latest) latest = day;
          if (a.passed || mine() < 0.45) break;
          day = addDays(day, 2);
        }
      }
      if (taken.length) await tx.insert(checks).values(taken);
      if (seen.length) await tx.insert(evidence).values(seen);
      await tx.update(users).set({ lastActiveAt: at(latest) }).where(eq(users.id, userId));
    }
    if (s.paused) log.push({ instituteId, actor: 'Super admin', action: 'Paused the institute', about: '', createdAt: at(addDays(today, -5)) });
    await tx.insert(activity).values(log);
    return admins[0]!.id;
  });
}

/** A made-up class for one visitor. The teacher in it is who they are signed in as. */
export const demoClass = (db: Db) => fill(db, { ...DEMO_SCHOOL, domain: `demo-${randomBytes(6).toString('hex')}` }, null, true);

/** Adds the made-up institutes that are not there yet. They are labelled as sample data everywhere. AI cost stays at zero, because no AI was used. */
export async function seedInstitutes(db: Db, passwordHash: string): Promise<{ name: string; admin: string; students: number }[]> {
  const there = new Set((await db.select({ name: institutes.name }).from(institutes)).map((i) => i.name));
  const out = [];
  for (const s of INSTITUTES) {
    if (there.has(s.name)) continue;
    await fill(db, s, passwordHash);
    out.push({ name: s.name, admin: `${s.admins[0]!.toLowerCase().replace(/[^a-z]+/g, '.')}@${s.domain}.example`, students: s.students });
  }
  return out;
}
