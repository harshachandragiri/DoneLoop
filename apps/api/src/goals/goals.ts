import { Body, Controller, Get, HttpCode, Inject, Injectable, Param, ParseUUIDPipe, Patch, Post, Put, Req } from '@nestjs/common';
import { CreateGoal, UpdateGoal, UpdateTopics, type Goal, type TopicInput } from '@doneloop/shared';
import { and, asc, eq, ne } from 'drizzle-orm';
import type { Request } from 'express';
import { z } from 'zod';
import { DB, type Db } from '../db/db.ts';
import { goals, schedules, studySessions, topics } from '../db/schema.ts';
import { AppError, parse } from '../errors.ts';
import { RunService } from '../runs/runs.ts';
import { SarvamError } from '../sarvam/client.ts';
import { SarvamService } from '../sarvam/sarvam.ts';
import { SessionService } from '../session/session.ts';
import { daysBetween, feasibility, plan, studyOrder } from './scheduler.ts';
import { structure, thinkThrough } from './syllabus.ts';

type GoalRow = typeof goals.$inferSelect;
export function todayIn(timezone: string, now = new Date()): string {
  return new Intl.DateTimeFormat('en-CA', { timeZone: timezone, year: 'numeric', month: '2-digit', day: '2-digit' }).format(now);
}
export const isTimezone = (tz: string) => {
  try {
    todayIn(tz);
    return true;
  } catch {
    return false;
  }
};

@Injectable()
export class GoalService {
  constructor(
    @Inject(DB) private readonly db: Db,
    @Inject(RunService) private readonly runs: RunService,
    @Inject(SarvamService) private readonly sarvam: SarvamService,
  ) {}

  async create(userId: string, input: CreateGoal): Promise<Goal> {
    if (!isTimezone(input.timezone)) throw new AppError(400, 'VALIDATION_FAILED', 'timezone: unknown time zone');
    this.checkDeadline(input.deadline, input.timezone);
    await this.runs.guard(userId);
    const drafted = await this.runs.run(userId, 'Create syllabus', async (ctx) => {
      // Thinking gives a better plan. If it fails, the structured step can still work from the goal alone.
      const outline = await ctx.step('Think through the goal', () => thinkThrough(this.sarvam.client, input, { onCall: ctx.onCall })).catch((e: unknown) => {
        if (e instanceof SarvamError && (e.errorClass === 'model' || e.errorClass === 'transient')) return null;
        throw e;
      });
      return ctx.step('Organise the topics', () => structure(this.sarvam.client, input, outline, { onCall: ctx.onCall }), (t) => `${t.length} topics`);
    });
    // The old goal is replaced only once the new one exists.
    await this.db.transaction(async (tx) => {
      await tx.update(goals).set({ status: 'archived' }).where(and(eq(goals.userId, userId), ne(goals.status, 'archived')));
      const [g] = await tx.insert(goals).values({ userId, ...input }).returning({ id: goals.id });
      await tx.insert(topics).values(drafted.map((t, position) => ({ userId, goalId: g!.id, position, ...t })));
    });
    return (await this.current(userId))!;
  }

  async current(userId: string): Promise<Goal | null> {
    const [g] = await this.db.select().from(goals).where(and(eq(goals.userId, userId), ne(goals.status, 'archived')));
    if (!g) return null;
    const list = await this.db.select().from(topics).where(and(eq(topics.userId, userId), eq(topics.goalId, g.id))).orderBy(asc(topics.position));
    const sessions = await this.db
      .select({ id: studySessions.id, topicId: studySessions.topicId, kind: studySessions.kind, day: studySessions.day, minutes: studySessions.minutes, done: studySessions.done, doneOn: studySessions.doneOn })
      .from(studySessions)
      .innerJoin(schedules, eq(schedules.id, studySessions.scheduleId))
      .where(and(eq(schedules.userId, userId), eq(schedules.goalId, g.id), eq(schedules.status, 'active')))
      .orderBy(asc(studySessions.ordinal));
    const learn = sessions.filter((s) => s.kind === 'learn');
    const total = learn.reduce((n, s) => n + s.minutes, 0);
    const today = todayIn(g.timezone);
    return {
      id: g.id, title: g.title, background: g.background, dailyMinutes: g.dailyMinutes, studyDays: g.studyDays, deadline: g.deadline, today,
      status: g.status as 'draft' | 'active',
      topics: list.map(({ id, position, title, objective, minutes, requires }) => ({ id, position, title, objective, minutes, requires })),
      feasibility: feasibility({ topics: list, dailyMinutes: g.dailyMinutes, studyDays: g.studyDays, start: g.status === 'draft' ? today : (sessions[0]?.day ?? today) }, g.deadline),
      sessions,
      completion: total ? Math.round((100 * learn.filter((s) => s.done).reduce((n, s) => n + s.minutes, 0)) / total) : 0,
    };
  }

  async update(userId: string, id: string, input: UpdateGoal): Promise<Goal> {
    const g = await this.draft(userId, id);
    if (input.deadline) this.checkDeadline(input.deadline, g.timezone);
    if (Object.keys(input).length) await this.db.update(goals).set(input).where(and(eq(goals.userId, userId), eq(goals.id, id), eq(goals.status, 'draft')));
    return (await this.current(userId))!;
  }

  async replaceTopics(userId: string, id: string, list: TopicInput[]): Promise<Goal> {
    await this.draft(userId, id);
    if (list.some((t) => t.requires.some((r) => r >= list.length))) throw new AppError(400, 'VALIDATION_FAILED', 'A topic depends on one that is not in the list.');
    if (!studyOrder(list)) throw new AppError(422, 'DEPENDENCY_CYCLE', 'These topics depend on each other in a loop.');
    await this.db.transaction(async (tx) => {
      await tx.delete(topics).where(and(eq(topics.userId, userId), eq(topics.goalId, id)));
      await tx.insert(topics).values(list.map((t, position) => ({ userId, goalId: id, position, ...t })));
    });
    return (await this.current(userId))!;
  }

  async approve(userId: string, id: string): Promise<Goal> {
    const g = await this.draft(userId, id);
    const current = (await this.current(userId))!;
    if (!current.feasibility.fits) throw new AppError(422, 'INFEASIBLE_SCHEDULE', `This plan finishes ${current.feasibility.daysLate} days after your deadline. Change the time, the deadline or the topics first.`);
    const planned = plan({ topics: current.topics, dailyMinutes: g.dailyMinutes, studyDays: g.studyDays, start: current.today });
    await this.db.transaction(async (tx) => {
      const [claimed] = await tx.update(goals).set({ status: 'active' }).where(and(eq(goals.userId, userId), eq(goals.id, id), eq(goals.status, 'draft'))).returning({ id: goals.id });
      if (!claimed) throw new AppError(409, 'INVALID_STATE', 'This plan was already approved.');
      const [s] = await tx.insert(schedules).values({ userId, goalId: id, version: 1, status: 'active', reason: 'First plan, approved by you' }).returning({ id: schedules.id });
      await tx.insert(studySessions).values(
        planned.map((p, ordinal) => ({ userId, scheduleId: s!.id, topicId: current.topics[p.topic]!.id, ordinal, kind: p.kind, day: p.day, minutes: p.minutes })),
      );
    });
    return (await this.current(userId))!;
  }

  async setDone(userId: string, sessionId: string, done: boolean): Promise<Goal> {
    const today = (await this.current(userId))?.today;
    const [s] = await this.db.update(studySessions).set({ done, doneOn: done ? today : null }).where(and(eq(studySessions.userId, userId), eq(studySessions.id, sessionId))).returning({ id: studySessions.id });
    if (!s) throw new AppError(404, 'NOT_FOUND', 'That study session no longer exists.');
    return (await this.current(userId))!;
  }

  private checkDeadline(deadline: string, timezone: string) {
    const left = daysBetween(todayIn(timezone), deadline);
    if (!(left >= 1)) throw new AppError(400, 'VALIDATION_FAILED', 'Choose a deadline after today.');
    if (left > 730) throw new AppError(400, 'VALIDATION_FAILED', 'Choose a deadline within two years.');
  }

  private async draft(userId: string, id: string): Promise<GoalRow> {
    const [g] = await this.db.select().from(goals).where(and(eq(goals.userId, userId), eq(goals.id, id), ne(goals.status, 'archived')));
    if (!g) throw new AppError(404, 'NOT_FOUND', 'That goal no longer exists.');
    if (g.status !== 'draft') throw new AppError(409, 'INVALID_STATE', 'This plan is already approved.');
    return g;
  }
}

@Controller('api/v1')
export class GoalController {
  constructor(
    @Inject(GoalService) private readonly goals: GoalService,
    @Inject(SessionService) private readonly sessions: SessionService,
  ) {}
  private async uid(req: Request) {
    return (await this.sessions.require(req)).id;
  }
  @Get('goal')
  async current(@Req() req: Request) {
    return { goal: await this.goals.current(await this.uid(req)) };
  }
  @Post('goals')
  async create(@Req() req: Request, @Body() body: unknown) {
    return this.goals.create(await this.uid(req), parse(CreateGoal, body));
  }
  @Patch('goals/:id')
  async update(@Req() req: Request, @Param('id', ParseUUIDPipe) id: string, @Body() body: unknown) {
    return this.goals.update(await this.uid(req), id, parse(UpdateGoal, body));
  }
  @Put('goals/:id/topics')
  async topics(@Req() req: Request, @Param('id', ParseUUIDPipe) id: string, @Body() body: unknown) {
    return this.goals.replaceTopics(await this.uid(req), id, parse(UpdateTopics, body).topics);
  }
  @Post('goals/:id/approve')
  @HttpCode(200)
  async approve(@Req() req: Request, @Param('id', ParseUUIDPipe) id: string) {
    return this.goals.approve(await this.uid(req), id);
  }
  @Patch('sessions/:id')
  async done(@Req() req: Request, @Param('id', ParseUUIDPipe) id: string, @Body() body: unknown) {
    return this.goals.setDone(await this.uid(req), id, parse(z.strictObject({ done: z.boolean() }), body).done);
  }
}
