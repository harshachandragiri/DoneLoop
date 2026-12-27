import { Body, Controller, Delete, Get, HttpCode, Inject, Injectable, Param, ParseUUIDPipe, Post, Put, Req } from '@nestjs/common';
import { SaveCourse, StartCourse, SuggestTopics, type Course, type Goal, type OpenCourse, type TopicInput } from '@doneloop/shared';
import { and, asc, desc, eq, inArray, ne, sql } from 'drizzle-orm';
import type { Request } from 'express';
import type { z } from 'zod';
import { DB, type Db } from '../db/db.ts';
import { concepts, courseConcepts, courses, courseTopics, documentPages, documents, goals, schedules, studySessions, topics, users } from '../db/schema.ts';
import { AppError, parse } from '../errors.ts';
import { GoalService, isTimezone, todayIn } from '../goals/goals.ts';
import { daysBetween, feasibility, plan, studyOrder } from '../goals/scheduler.ts';
import { structure } from '../goals/syllabus.ts';
import { LearnerService } from '../learner/learner.ts';
import { RunService } from '../runs/runs.ts';
import { SarvamService } from '../sarvam/sarvam.ts';
import { SessionService, type User } from '../session/session.ts';
import { ClassService } from './class.ts';
import { InstituteService } from './institutes.ts';

const TIMEZONE = 'Asia/Kolkata';
type Row = typeof courses.$inferSelect;
type Save = z.output<typeof SaveCourse>;

/** A course is for one group, or for everyone. */
const reaches = (c: { groupId: string | null }, u: { groupId: string | null }) => !c.groupId || c.groupId === u.groupId;

@Injectable()
export class CourseService {
  /** Courses being published. A second click would pay for the same concepts twice. */
  private readonly publishing = new Set<string>();
  constructor(
    @Inject(DB) private readonly db: Db,
    @Inject(InstituteService) private readonly institutes: InstituteService,
    @Inject(LearnerService) private readonly learner: LearnerService,
    @Inject(GoalService) private readonly goals: GoalService,
    @Inject(RunService) private readonly runs: RunService,
    @Inject(SarvamService) private readonly sarvam: SarvamService,
  ) {}
  private mine = (instituteId: string, id: string) => and(eq(courses.instituteId, instituteId), eq(courses.id, id));

  async list(instituteId: string, only?: 'published'): Promise<Course[]> {
    const rows = await this.db.select({ c: courses, teacher: users.displayName }).from(courses).leftJoin(users, and(eq(users.id, courses.teacherId), eq(users.instituteId, instituteId))).where(and(eq(courses.instituteId, instituteId), only ? eq(courses.status, only) : undefined)).orderBy(desc(courses.createdAt));
    const [list, started] = await Promise.all([
      this.db.select().from(courseTopics).where(eq(courseTopics.instituteId, instituteId)).orderBy(asc(courseTopics.position)),
      this.db.select({ id: goals.courseId, n: sql<number>`count(distinct ${goals.userId})::int` }).from(goals).innerJoin(users, eq(users.id, goals.userId)).innerJoin(courses, eq(courses.id, goals.courseId)).where(and(eq(users.instituteId, instituteId), eq(courses.instituteId, instituteId))).groupBy(goals.courseId),
    ]);
    return rows.map(({ c, teacher }) => ({
      id: c.id, groupId: c.groupId, title: c.title, dueOn: c.dueOn, passMark: c.passMark, status: c.status, teacher,
      topics: list.filter((t) => t.courseId === c.id).map(({ title, objective, minutes, requires }) => ({ title, objective, minutes, requires })),
      started: started.find((s) => s.id === c.id)?.n ?? 0,
    }));
  }
  private async one(instituteId: string, id: string): Promise<Row> {
    const [c] = await this.db.select().from(courses).where(this.mine(instituteId, id));
    if (!c) throw new AppError(404, 'NOT_FOUND', 'That course does not exist.');
    return c;
  }
  private async read(instituteId: string, id: string): Promise<Course> {
    return (await this.list(instituteId)).find((c) => c.id === id)!;
  }

  /** The same rules as a learner's own plan. */
  private async check(instituteId: string, { topics: list, dueOn, groupId }: Save) {
    await this.institutes.group(instituteId, groupId);
    if (daysBetween(todayIn(TIMEZONE), dueOn) < 1) throw new AppError(400, 'VALIDATION_FAILED', 'Choose a due date after today.');
    if (list.some((t) => t.requires.some((r) => r >= list.length))) throw new AppError(400, 'VALIDATION_FAILED', 'A topic depends on one that is not in the list.');
    if (!studyOrder(list)) throw new AppError(422, 'DEPENDENCY_CYCLE', 'These topics depend on each other in a loop.');
  }
  async create(teacher: User, instituteId: string, input: Save): Promise<Course> {
    await this.check(instituteId, input);
    const { topics: list, ...course } = input;
    const id = await this.db.transaction(async (tx) => {
      const [c] = await tx.insert(courses).values({ ...course, instituteId, teacherId: teacher.id }).returning({ id: courses.id });
      await tx.insert(courseTopics).values(list.map((t, position) => ({ ...t, instituteId, courseId: c!.id, position })));
      return c!.id;
    });
    await this.institutes.log(instituteId, teacher, 'Made a course', input.title);
    return this.read(instituteId, id);
  }
  /** Topics are fixed once students can start, because their plans were made from them. */
  async save(teacher: User, instituteId: string, id: string, input: Save): Promise<Course> {
    const c = await this.one(instituteId, id);
    await this.check(instituteId, input);
    if (this.publishing.has(id)) throw new AppError(409, 'INVALID_STATE', 'This course is being published. Wait a moment.');
    const { topics: list, ...course } = input;
    await this.db.transaction(async (tx) => {
      if (c.status === 'published') return void (await tx.update(courses).set({ title: course.title, dueOn: course.dueOn, groupId: course.groupId }).where(this.mine(instituteId, id)));
      const [still] = await tx.update(courses).set(course).where(and(this.mine(instituteId, id), eq(courses.status, 'draft'))).returning({ id: courses.id });
      if (!still) throw new AppError(409, 'INVALID_STATE', 'This course was published in the meantime.');
      await tx.delete(courseTopics).where(and(eq(courseTopics.instituteId, instituteId), eq(courseTopics.courseId, id)));
      await tx.insert(courseTopics).values(list.map((t, position) => ({ ...t, instituteId, courseId: id, position })));
    });
    await this.institutes.log(instituteId, teacher, 'Changed a course', input.title);
    return this.read(instituteId, id);
  }
  async remove(teacher: User, instituteId: string, id: string) {
    const c = await this.one(instituteId, id);
    if (c.status === 'published') throw new AppError(409, 'INVALID_STATE', 'A published course stays, because students may have started it.');
    await this.db.delete(courses).where(and(this.mine(instituteId, id), eq(courses.status, 'draft')));
    await this.institutes.log(instituteId, teacher, 'Deleted a draft course', c.title);
  }

  /** Topics from a syllabus, for the teacher to look over. Nothing is saved. */
  async suggest(teacher: User, { title, level, syllabus, documentId }: SuggestTopics): Promise<TopicInput[]> {
    let text = syllabus;
    if (documentId) {
      const pages = await this.db.select({ blocks: documentPages.blocks }).from(documentPages).innerJoin(documents, eq(documents.id, documentPages.documentId)).where(and(eq(documents.userId, teacher.id), eq(documents.id, documentId), eq(documents.status, 'ready'))).orderBy(asc(documentPages.page));
      if (!pages.length) throw new AppError(404, 'NOT_FOUND', 'That document is not ready, or it is not yours.');
      text = pages.flatMap((p) => p.blocks.map((b) => b.text)).join('\n').slice(0, 12_000);
    }
    await this.runs.guard(teacher.id);
    const clean = (s: string) => s.replace(/[<>]/g, ' ').trim();
    return this.runs.run(teacher.id, 'Suggest course topics', (ctx) => ctx.step('Read the syllabus', () => structure(this.sarvam.client, { title: clean(title), background: clean(level) || 'A class of students.' }, clean(text) || null, { onCall: ctx.onCall }), (t) => `${t.length} topics`), title);
  }

  /** The class's concepts are written here, once. If the AI stops halfway, publishing again goes on from there. */
  async publish(teacher: User, instituteId: string, id: string): Promise<Course> {
    const c = await this.one(instituteId, id);
    if (c.status === 'published') throw new AppError(409, 'INVALID_STATE', 'This course is already published.');
    if (daysBetween(todayIn(TIMEZONE), c.dueOn) < 1) throw new AppError(400, 'VALIDATION_FAILED', 'The due date has passed. Choose a new one first.');
    if (this.publishing.has(id)) throw new AppError(409, 'INVALID_STATE', 'This course is being published. Wait a moment.');
    this.publishing.add(id);
    try {
      await this.runs.guard(teacher.id);
      const list = await this.db.select().from(courseTopics).where(and(eq(courseTopics.instituteId, instituteId), eq(courseTopics.courseId, id))).orderBy(asc(courseTopics.position));
      await this.runs.run(teacher.id, 'Publish a course', async (ctx) => {
        for (const n of studyOrder(list)!) {
          const topic = list[n]!;
          const of = (ids: string[]) => this.db.select().from(courseConcepts).where(and(eq(courseConcepts.instituteId, instituteId), inArray(courseConcepts.courseTopicId, ids))).orderBy(asc(courseConcepts.position));
          if ((await of([topic.id])).length) continue;
          const before = topic.requires.flatMap((r) => list[r]?.id ?? []);
          const drawn = await this.learner.draw(c.title, topic, before.length ? await of(before) : [], ctx);
          await this.db.insert(courseConcepts).values(drawn.map((k) => ({ ...k, instituteId, courseTopicId: topic.id })));
        }
      }, c.title);
      await this.db.update(courses).set({ status: 'published' }).where(this.mine(instituteId, id));
    } finally {
      this.publishing.delete(id);
    }
    await this.institutes.log(instituteId, teacher, 'Published a course', c.title);
    return this.read(instituteId, id);
  }

  async open(user: User): Promise<OpenCourse[]> {
    if (!user.instituteId || user.institute!.paused) return [];
    const [list, now] = await Promise.all([this.list(user.instituteId, 'published'), this.db.select({ id: goals.courseId }).from(goals).where(and(eq(goals.userId, user.id), ne(goals.status, 'archived')))]);
    return list.filter((c) => reaches(c, user) || now[0]?.id === c.id).map((c) => ({ id: c.id, title: c.title, dueOn: c.dueOn, teacher: c.teacher, topics: c.topics.map(({ title, minutes }) => ({ title, minutes })), current: now[0]?.id === c.id }));
  }

  /** Makes an ordinary plan from the course, so everything else works as it does for a plan of one's own. */
  async start(user: User, id: string, input: StartCourse): Promise<Goal> {
    const instituteId = user.instituteId;
    if (!instituteId || user.institute!.paused) throw new AppError(404, 'NOT_FOUND', 'That course does not exist.');
    if (!isTimezone(input.timezone)) throw new AppError(400, 'VALIDATION_FAILED', 'timezone: unknown time zone');
    const c = await this.one(instituteId, id);
    if (c.status !== 'published' || !reaches(c, user)) throw new AppError(404, 'NOT_FOUND', 'That course does not exist.');
    const now = await this.db.select({ courseId: goals.courseId }).from(goals).where(and(eq(goals.userId, user.id), ne(goals.status, 'archived')));
    if (now[0]?.courseId === id) throw new AppError(409, 'INVALID_STATE', 'You have already started this course.');
    if (now.length && !input.replace) throw new AppError(409, 'HAS_PLAN', 'You already have a plan. Starting this course replaces it.');
    const list = await this.db.select().from(courseTopics).where(and(eq(courseTopics.instituteId, instituteId), eq(courseTopics.courseId, id))).orderBy(asc(courseTopics.position));
    const known = await this.db.select().from(courseConcepts).where(and(eq(courseConcepts.instituteId, instituteId), inArray(courseConcepts.courseTopicId, list.map((t) => t.id))));
    const today = todayIn(input.timezone);
    const work = { topics: list, dailyMinutes: input.dailyMinutes, studyDays: input.studyDays, start: today };
    const fit = feasibility(work, c.dueOn);
    if (!fit.fits) throw new AppError(422, 'INFEASIBLE_SCHEDULE', `At this pace you finish ${fit.daysLate} ${fit.daysLate === 1 ? 'day' : 'days'} after the due date.${fit.dailyMinutesToFit ? ` It fits with ${fit.dailyMinutesToFit / 60} hours a day.` : ' Ask your teacher for a later date.'}`);
    await this.db.transaction(async (tx) => {
      const userId = user.id;
      await tx.update(goals).set({ status: 'archived' }).where(and(eq(goals.userId, userId), ne(goals.status, 'archived')));
      const [g] = await tx.insert(goals).values({ userId, courseId: id, title: c.title, background: `A course of ${user.institute!.name}.`, dailyMinutes: input.dailyMinutes, studyDays: input.studyDays, deadline: c.dueOn, timezone: input.timezone, passMark: c.passMark, status: 'active' }).returning({ id: goals.id });
      const goalId = g!.id;
      const made = await tx.insert(topics).values(list.map(({ title, objective, minutes, requires, position, id: courseTopicId }) => ({ userId, goalId, courseTopicId, position, title, objective, minutes, requires }))).returning({ id: topics.id, position: topics.position, from: topics.courseTopicId });
      const copy = new Map(known.map((k) => [k.id, crypto.randomUUID() as string]));
      if (known.length) await tx.insert(concepts).values(known.map((k) => ({ id: copy.get(k.id)!, userId, topicId: made.find((t) => t.from === k.courseTopicId)!.id, courseConceptId: k.id, position: k.position, name: k.name, idea: k.idea, requires: k.requires.flatMap((r) => copy.get(r) ?? []) })));
      const [s] = await tx.insert(schedules).values({ userId, goalId, version: 1, status: 'active', reason: `Started the course ${c.title}` }).returning({ id: schedules.id });
      await tx.insert(studySessions).values(plan(work).map((p, ordinal) => ({ userId, scheduleId: s!.id, topicId: made.find((t) => t.position === p.topic)!.id, ordinal, kind: p.kind, day: p.day, minutes: p.minutes })));
    });
    return (await this.goals.current(user.id))!;
  }
}

@Controller('api/v1/institute')
export class CourseController {
  constructor(
    @Inject(CourseService) private readonly courses: CourseService,
    @Inject(ClassService) private readonly classes: ClassService,
    @Inject(SessionService) private readonly sessions: SessionService,
  ) {}
  @Get('class')
  async class(@Req() req: Request) {
    return { items: await this.classes.reports((await this.sessions.admin(req)).instituteId) };
  }
  @Get('courses')
  async list(@Req() req: Request) {
    return { items: await this.courses.list((await this.sessions.admin(req)).instituteId) };
  }
  @Post('courses/suggest')
  @HttpCode(200)
  async suggest(@Req() req: Request, @Body() body: unknown) {
    const { user } = await this.sessions.admin(req);
    return { topics: await this.courses.suggest(user, parse(SuggestTopics, body)) };
  }
  @Post('courses')
  @HttpCode(200)
  async create(@Req() req: Request, @Body() body: unknown) {
    const { user, instituteId } = await this.sessions.admin(req);
    return this.courses.create(user, instituteId, parse(SaveCourse as z.ZodType<Save>, body));
  }
  @Put('courses/:id')
  async save(@Req() req: Request, @Param('id', ParseUUIDPipe) id: string, @Body() body: unknown) {
    const { user, instituteId } = await this.sessions.admin(req);
    return this.courses.save(user, instituteId, id, parse(SaveCourse as z.ZodType<Save>, body));
  }
  @Delete('courses/:id')
  async remove(@Req() req: Request, @Param('id', ParseUUIDPipe) id: string) {
    const { user, instituteId } = await this.sessions.admin(req);
    await this.courses.remove(user, instituteId, id);
    return {};
  }
  @Post('courses/:id/publish')
  @HttpCode(200)
  async publish(@Req() req: Request, @Param('id', ParseUUIDPipe) id: string) {
    const { user, instituteId } = await this.sessions.admin(req);
    return this.courses.publish(user, instituteId, id);
  }
}

/** What a student sees of their institute's courses. */
@Controller('api/v1/courses')
export class OpenCourseController {
  constructor(
    @Inject(CourseService) private readonly courses: CourseService,
    @Inject(SessionService) private readonly sessions: SessionService,
  ) {}
  @Get()
  async list(@Req() req: Request) {
    return { items: await this.courses.open(await this.sessions.require(req)) };
  }
  @Post(':id/start')
  @HttpCode(200)
  async start(@Req() req: Request, @Param('id', ParseUUIDPipe) id: string, @Body() body: unknown) {
    return this.courses.start(await this.sessions.require(req), id, parse(StartCourse, body));
  }
}
