import { Inject, Injectable } from '@nestjs/common';
import type { ClassReport, ClassStudent } from '@doneloop/shared';
import { and, asc, desc, eq, inArray, sql } from 'drizzle-orm';
import { DB, type Db } from '../db/db.ts';
import { checks, concepts, courseConcepts, courses, courseTopics, evidence, goals, schedules, studySessions, topics, users } from '../db/schema.ts';
import { stand } from '../learner/understanding.ts';

export interface FinishedCheck { studentId: string; student: string; course: string; topic: string; day: string | null; score: number; quiz: number | null; talk: number | null; passed: boolean }
const mean = (l: number[]) => (l.length ? Math.round(l.reduce((n, v) => n + v, 0) / l.length) : null);

/** One student who missed an idea says little about a class, so ideas tested on fewer than this come last. */
export const ENOUGH = 3;

/** Someone who tried and failed comes first, because waiting makes that worse. */
export function statusOf(s: { started: boolean; proven: number; topics: number; failing: number; behindMinutes: number; dailyMinutes: number }): ClassStudent['status'] {
  if (!s.started) return 'not started';
  if (s.topics && s.proven === s.topics) return 'finished';
  if (s.failing) return 'needs help';
  // One missed day is ordinary.
  return s.behindMinutes > s.dailyMinutes ? 'behind' : 'on track';
}

/** What a class shows about its course work. Chats, notes, documents and a student's own words are never read here. */
@Injectable()
export class ClassService {
  constructor(@Inject(DB) private readonly db: Db) {}

  private async load(instituteId: string) {
    const [set, students] = await Promise.all([
      this.db.select().from(courses).where(and(eq(courses.instituteId, instituteId), eq(courses.status, 'published'))).orderBy(desc(courses.createdAt)),
      this.db.select({ id: users.id, name: users.displayName, groupId: users.groupId, last: users.lastActiveAt }).from(users).where(and(eq(users.instituteId, instituteId), eq(users.role, 'learner'))).orderBy(asc(users.displayName)),
    ]);
    if (!set.length) return { set, students, topicsOf: [], ideas: [], plans: [], results: [], time: [], seen: [] };
    // Both ends are held to the institute: the course, and the student who made a plan from it.
    const ours = and(eq(users.instituteId, instituteId), eq(users.role, 'learner'), inArray(goals.courseId, set.map((c) => c.id)));
    const [topicsOf, ideas, all] = await Promise.all([
      this.db.select().from(courseTopics).where(eq(courseTopics.instituteId, instituteId)).orderBy(asc(courseTopics.position)),
      this.db.select().from(courseConcepts).where(eq(courseConcepts.instituteId, instituteId)).orderBy(asc(courseConcepts.position)),
      this.db.select({ id: goals.id, userId: goals.userId, courseId: goals.courseId, dailyMinutes: goals.dailyMinutes }).from(goals).innerJoin(users, eq(users.id, goals.userId)).where(ours).orderBy(desc(goals.createdAt)),
    ]);
    // Someone who started a course twice is judged by the later time.
    const plans = all.filter((g, i) => all.findIndex((x) => x.userId === g.userId && x.courseId === g.courseId) === i);
    const ids = plans.map((g) => g.id);
    if (!ids.length) return { set, students, topicsOf, ideas, plans, results: [], time: [], seen: [] };
    const learn = sql`${studySessions.kind} = 'learn'`;
    const late = sql`${studySessions.day} < (now() at time zone ${goals.timezone})::date`;
    const [results, time, seen] = await Promise.all([
      this.db.select({ goalId: topics.goalId, topicId: topics.courseTopicId, score: checks.score, quiz: checks.quizScore, talk: checks.talkScore, passed: checks.passed, day: checks.finishedOn }).from(checks).innerJoin(topics, eq(topics.id, checks.topicId)).where(and(inArray(topics.goalId, ids), eq(checks.status, 'finished'))).orderBy(asc(checks.createdAt)),
      this.db.select({ goalId: schedules.goalId, studied: sql<number>`coalesce(sum(${studySessions.minutes}) filter (where ${studySessions.done}), 0)::int`, behind: sql<number>`coalesce(sum(${studySessions.minutes}) filter (where ${learn} and not ${studySessions.done} and ${late}), 0)::int`, planned: sql<number>`coalesce(sum(${studySessions.minutes}) filter (where ${studySessions.day} <= (now() at time zone ${goals.timezone})::date), 0)::int` })
        .from(studySessions).innerJoin(schedules, eq(schedules.id, studySessions.scheduleId)).innerJoin(goals, eq(goals.id, schedules.goalId)).where(and(inArray(schedules.goalId, ids), eq(schedules.status, 'active'))).groupBy(schedules.goalId),
      this.db.select({ goalId: topics.goalId, ideaId: concepts.courseConceptId, conceptId: evidence.conceptId, attemptId: evidence.attemptId, result: evidence.result, misconception: evidence.misconception }).from(evidence).innerJoin(concepts, eq(concepts.id, evidence.conceptId)).innerJoin(topics, eq(topics.id, concepts.topicId)).where(inArray(topics.goalId, ids)).orderBy(asc(evidence.createdAt)),
    ]);
    return { set, students, topicsOf, ideas, plans, results, time, seen };
  }

  async reports(instituteId: string): Promise<ClassReport[]> {
    return (await this.all(instituteId)).reports;
  }

  /** `free` are the students who could pick from several courses and have picked none. */
  async all(instituteId: string): Promise<{ reports: ClassReport[]; checks: FinishedCheck[]; free: string[] }> {
    const d = await this.load(instituteId);
    const finished: FinishedCheck[] = [];
    // There is one plan at a time, so someone busy with another course has not failed to start this one.
    const idle = d.students.filter((s) => !d.plans.some((g) => g.userId === s.id));
    /** A course is expected of its own group, and of everyone when there is nothing else to pick. */
    const expected = (s: (typeof idle)[number], c: (typeof d.set)[number]) => (c.groupId ? c.groupId === s.groupId : d.set.filter((x) => !x.groupId || x.groupId === s.groupId).length === 1);
    const reports = d.set.map((c): ClassReport => {
      const list = d.topicsOf.filter((t) => t.courseId === c.id);
      const plans = d.plans.filter((g) => g.courseId === c.id);
      const mine = new Set(plans.map((g) => g.id));
      const ideas = d.ideas.filter((k) => list.some((t) => t.id === k.courseTopicId));
      /** For each plan and idea, where that student stands now. */
      const groups = new Map<string, (typeof d.seen)[number][]>();
      for (const e of d.seen) if (mine.has(e.goalId) && e.ideaId) groups.set(`${e.goalId} ${e.ideaId}`, [...(groups.get(`${e.goalId} ${e.ideaId}`) ?? []), e]);
      const at = new Map([...groups].map(([k, l]) => [k, stand(l)!]));
      const here = d.students.filter((s) => plans.some((g) => g.userId === s.id) || (idle.includes(s) && expected(s, c)));
      const students = here.map((s): ClassStudent & { failing: number } => {
        const g = plans.find((x) => x.userId === s.id);
        const taken = g ? d.results.filter((r) => r.goalId === g.id) : [];
        const by = list.map((t) => taken.filter((r) => r.topicId === t.id)).filter((l) => l.length);
        const proven = by.filter((l) => l.some((r) => r.passed)).length;
        const time = d.time.find((t) => t.goalId === g?.id);
        for (const r of taken) finished.push({ studentId: s.id, student: s.name, course: c.title, topic: list.find((t) => t.id === r.topicId)?.title ?? '', day: r.day, score: r.score!, quiz: r.quiz, talk: r.talk, passed: Boolean(r.passed) });
        const row = { proven, topics: list.length, behindMinutes: time?.behind ?? 0, failing: by.length - proven };
        return {
          id: s.id, name: s.name, ...row, place: null, checks: taken.length, average: mean(by.map((l) => Math.max(...l.map((r) => r.score!)))), studiedMinutes: time?.studied ?? 0, plannedMinutes: time?.planned ?? 0, lastActiveAt: s.last?.toISOString() ?? null,
          status: statusOf({ ...row, started: Boolean(g), dailyMinutes: g?.dailyMinutes ?? 0 }),
          weak: g ? ideas.filter((k) => at.get(`${g.id} ${k.id}`)?.state === 'weak').map((k) => k.name) : [],
        };
      });
      const ranked = students.filter((s) => s.average !== null).sort((a, b) => b.proven - a.proven || b.average! - a.average!);
      // The same result is the same place.
      ranked.forEach((s, i) => (s.place = i && ranked[i - 1]!.proven === s.proven && ranked[i - 1]!.average === s.average ? ranked[i - 1]!.place : i + 1));
      return {
        courseId: c.id, groupId: c.groupId, title: c.title, dueOn: c.dueOn, passMark: c.passMark,
        students: students.map(({ failing: _, ...s }) => s),
        topics: list.map((t) => {
          const by = plans.map((g) => d.results.filter((r) => r.goalId === g.id && r.topicId === t.id)).filter((l) => l.length);
          return { title: t.title, checked: by.length, passed: by.filter((l) => l.some((r) => r.passed)).length, average: mean(by.map((l) => Math.max(...l.map((r) => r.score!)))) };
        }),
        ideas: ideas.flatMap((k) => {
          const by = plans.flatMap((g) => at.get(`${g.id} ${k.id}`) ?? []);
          const weak = by.filter((s) => s.state === 'weak');
          return by.length ? [{ topic: list.find((t) => t.id === k.courseTopicId)!.title, name: k.name, idea: k.idea, tested: by.length, weak: weak.length, believed: [...new Set(weak.flatMap((s) => s.misconception ?? []))].slice(0, 3) }] : [];
        }).sort((a, b) => Number(b.tested >= ENOUGH) - Number(a.tested >= ENOUGH) || b.weak / b.tested - a.weak / a.tested || b.weak - a.weak),
      };
    });
    return { reports, checks: finished, free: idle.filter((s) => !d.set.some((c) => expected(s, c))).map((s) => s.id) };
  }
}
