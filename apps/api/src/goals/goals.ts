import { Body, Controller, Get, HttpCode, Inject, Injectable, Param, ParseUUIDPipe, Patch, Post, Put, Req } from '@nestjs/common';
import { CreateGoal, PassMark, Replan, UpdateGoal, UpdateTopics, type Goal, type ReplanPreview, type TopicInput } from '@doneloop/shared';
import { and, asc, eq, inArray, ne, sql } from 'drizzle-orm';
import type { Request } from 'express';
import { z } from 'zod';
import { DB, type Db } from '../db/db.ts';
import { checks, goals, schedules, studySessions, topics, users } from '../db/schema.ts';
import { AppError, parse } from '../errors.ts';
import { RunService } from '../runs/runs.ts';
import { SarvamError } from '../sarvam/client.ts';
import { SarvamService } from '../sarvam/sarvam.ts';
import { SessionService } from '../session/session.ts';
import { addDays, daysBetween, feasibility, plan, remaining, studyOrder } from './scheduler.ts';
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

const left = ({ topics, sessions, ...rest }: Pick<Goal, 'topics' | 'sessions' | 'today' | 'dailyMinutes' | 'studyDays'>) =>
  remaining({ ...rest, topics, sessions: sessions.map((s) => ({ topic: topics.findIndex((t) => t.id === s.topicId), kind: s.kind, day: s.day, minutes: s.minutes })), done: sessions.map((s) => s.done) });

@Injectable()
export class GoalService {
  constructor(
    @Inject(DB) private readonly db: Db,
    @Inject(RunService) private readonly runs: RunService,
    @Inject(SarvamService) private readonly sarvam: SarvamService,
  ) {}

  /** Learners whose plan is being built. In memory, which is enough while there is one server. */
  private readonly building = new Set<string>();

  async create(userId: string, input: CreateGoal): Promise<Goal> {
    // A second click would pay for the same plan twice.
    if (this.building.has(userId)) throw new AppError(409, 'ALREADY_BUILDING', 'Your plan is already being built. It can take up to a minute.');
    this.building.add(userId);
    try {
      return await this.build(userId, input);
    } finally {
      this.building.delete(userId);
    }
  }
  private async build(userId: string, { openDeadline, ...input }: CreateGoal): Promise<Goal> {
    if (!isTimezone(input.timezone)) throw new AppError(400, 'VALIDATION_FAILED', 'timezone: unknown time zone');
    this.checkDeadline(input.deadline, input.timezone);
    await this.runs.guard(userId);
    const [me] = await this.db.select({ p: users.preferences }).from(users).where(eq(users.id, userId));
    const learner = { title: input.title, background: [input.background, me?.p.about, me?.p.purpose && `Reason for learning: ${me.p.purpose}`].filter(Boolean).join('\n') };
    const drafted = await this.runs.run(userId, 'Create syllabus', async (ctx) => {
      // Thinking gives a better plan. If it fails, the structured step can still work from the goal alone.
      const outline = await ctx.step('Think through the goal', () => thinkThrough(this.sarvam.client, learner, { onCall: ctx.onCall })).catch((e: unknown) => {
        if (e instanceof SarvamError && (e.errorClass === 'model' || e.errorClass === 'transient')) return null;
        throw e;
      });
      return ctx.step('Organise the topics', () => structure(this.sarvam.client, learner, outline, { onCall: ctx.onCall }), (t) => `${t.length} topics`);
    });
    if (openDeadline) {
      // A week to spare, because nobody studies exactly to plan.
      const { finish } = feasibility({ topics: drafted, dailyMinutes: input.dailyMinutes, studyDays: input.studyDays, start: todayIn(input.timezone) }, input.deadline);
      const latest = addDays(todayIn(input.timezone), 730);
      input.deadline = addDays(finish, 7) < latest ? addDays(finish, 7) : latest;
    }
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
    const versions = await this.db.select({ id: schedules.id, version: schedules.version, createdAt: schedules.createdAt }).from(schedules).where(and(eq(schedules.userId, userId), eq(schedules.goalId, g.id))).orderBy(asc(schedules.version));
    const old = versions.length > 1 ? await this.db.select({ scheduleId: studySessions.scheduleId, day: studySessions.day }).from(studySessions).where(and(eq(studySessions.userId, userId), eq(studySessions.done, false), inArray(studySessions.scheduleId, versions.slice(0, -1).map((v) => v.id)))) : [];
    const missedDays = [...new Set(old.filter((s) => s.day < todayIn(g.timezone, versions[versions.findIndex((v) => v.id === s.scheduleId) + 1]!.createdAt)).map((s) => s.day))].sort();
    const [active] = await this.db.select({ version: schedules.version, reason: schedules.reason }).from(schedules).where(and(eq(schedules.userId, userId), eq(schedules.goalId, g.id), eq(schedules.status, 'active')));
    const proof = await this.db
      .select({ topicId: checks.topicId, best: sql<number>`max(${checks.score})::int`, passed: sql<boolean>`bool_or(${checks.passed})` })
      .from(checks).where(and(eq(checks.userId, userId), eq(checks.status, 'finished'))).groupBy(checks.topicId);
    const shown = list.map(({ id, position, title, objective, minutes, requires }) => {
      const p = proof.find((x) => x.topicId === id);
      return { id, position, title, objective, minutes, requires, best: p?.best ?? null, passed: p?.passed ?? false };
    });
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
      topics: shown,
      // A running plan is judged by what is left from today, so missed days show up as a later finish.
      feasibility:
        g.status === 'draft'
          ? feasibility({ topics: list, dailyMinutes: g.dailyMinutes, studyDays: g.studyDays, start: today }, g.deadline)
          : feasibility(left({ topics: shown, sessions, today, dailyMinutes: g.dailyMinutes, studyDays: g.studyDays }).input, g.deadline, learn.findLast((s) => s.done)?.day ?? today),
      sessions,
      passMark: g.passMark, planVersion: active?.version ?? null, planReason: active?.reason ?? null, missedDays,
      // 100% is only for a plan with nothing left, however little that is.
      completion: !total ? 0 : learn.every((s) => s.done) ? 100 : Math.min(99, Math.round((100 * learn.filter((s) => s.done).reduce((n, s) => n + s.minutes, 0)) / total)),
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
    if (!current.feasibility.fits) throw new AppError(422, 'INFEASIBLE_SCHEDULE', `This plan finishes ${current.feasibility.daysLate} ${current.feasibility.daysLate === 1 ? 'day' : 'days'} after your deadline. Change the time, the deadline or the topics first.`);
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
    const goal = await this.current(userId);
    // A page left open can still show an older plan. Its sessions are history and stay as they were.
    if (!goal?.sessions.some((s) => s.id === sessionId)) throw new AppError(404, 'NOT_FOUND', 'That study session no longer exists.');
    // Marking it again must not move the day it was finished.
    const doneOn = done ? sql`case when ${studySessions.done} then ${studySessions.doneOn} else ${goal.today}::date end` : null;
    const [s] = await this.db.update(studySessions).set({ done, doneOn }).where(and(eq(studySessions.userId, userId), eq(studySessions.id, sessionId))).returning({ id: studySessions.id });
    if (!s) throw new AppError(404, 'NOT_FOUND', 'That study session no longer exists.');
    return (await this.current(userId))!;
  }

  async setPassMark(userId: string, id: string, passMark: number): Promise<Goal> {
    const [g] = await this.db.update(goals).set({ passMark }).where(and(eq(goals.userId, userId), eq(goals.id, id), ne(goals.status, 'archived'))).returning({ id: goals.id });
    if (!g) throw new AppError(404, 'NOT_FOUND', 'That goal no longer exists.');
    return (await this.current(userId))!;
  }

  /** Works out a changed plan without saving anything. */
  async replanned(userId: string, id: string, change: Replan) {
    const goal = await this.current(userId);
    if (!goal || goal.id !== id) throw new AppError(404, 'NOT_FOUND', 'That goal no longer exists.');
    if (goal.status !== 'active') throw new AppError(409, 'INVALID_STATE', 'Approve this plan first.');
    if (goal.planVersion !== change.version) throw new AppError(409, 'PLAN_CHANGED', 'Your plan changed in the meantime. Look at it again, then decide.');
    if (change.deadline) {
      const ahead = daysBetween(goal.today, change.deadline);
      if (!(ahead >= 1 && ahead <= 730)) throw new AppError(400, 'VALIDATION_FAILED', 'Choose a deadline after today and within two years.');
    }
    const more = new Map((change.extra ?? []).map((x) => [x.topicId, x.minutes]));
    if ([...more.keys()].some((t) => !goal.topics.some((x) => x.id === t && !x.passed))) throw new AppError(404, 'NOT_FOUND', 'That topic is not open in your plan.');
    const settings = { dailyMinutes: change.dailyMinutes ?? goal.dailyMinutes, studyDays: change.studyDays ?? goal.studyDays, deadline: change.deadline ?? goal.deadline };
    const topics = goal.topics.map((t) => ({ ...t, minutes: Math.min(1200, t.minutes + (more.get(t.id) ?? 0)) }));
    const work = left({ topics, sessions: goal.sessions, today: goal.today, ...settings });
    const fit = feasibility(work.input, settings.deadline, goal.feasibility.finish);
    const planned = plan(work.input);
    const nextDays = [...new Set(planned.map((p) => p.day))].slice(0, 5).map((day) => ({ day, items: planned.filter((p) => p.day === day).reduce<ReplanPreview['nextDays'][number]['items']>((all, p) => {
      // Two blocks of one topic on one day are one thing to do.
      const topicId = goal.topics[p.topic]!.id;
      const same = all.find((x) => x.topicId === topicId && x.kind === p.kind);
      if (same) same.minutes += p.minutes;
      else all.push({ topicId, kind: p.kind, minutes: p.minutes });
      return all;
    }, []) }));
    const preview: ReplanPreview = {
      fits: fit.fits, finish: fit.finish, finishNow: goal.feasibility.finish, daysLate: fit.daysLate, spareDays: Math.max(0, daysBetween(fit.finish, settings.deadline)),
      dailyMinutesToFit: fit.dailyMinutesToFit, leftMinutes: work.left, freedMinutes: work.freed, missedMinutes: work.missed, nextDays,
    };
    return { goal, topics, settings, planned, preview };
  }

  /** Saves the change as a new version. Finished sessions move across untouched, and the old version is kept. */
  async replan(userId: string, id: string, change: Replan): Promise<Goal> {
    const { goal, topics: list, settings, planned, preview } = await this.replanned(userId, id, change);
    if (!preview.fits) throw new AppError(422, 'INFEASIBLE_SCHEDULE', `That finishes ${preview.daysLate} day${preview.daysLate === 1 ? '' : 's'} after your deadline. Change the time, the days or the deadline.`);
    const h = (m: number) => `${m / 60} h`;
    const reason = [
      change.dailyMinutes && change.dailyMinutes !== goal.dailyMinutes && `daily time from ${h(goal.dailyMinutes)} to ${h(change.dailyMinutes)}`,
      change.studyDays && 'study days changed',
      change.deadline && change.deadline !== goal.deadline && `deadline moved to ${change.deadline}`,
      ...(change.extra ?? []).map((x) => `${h(x.minutes)} more for ${goal.topics.find((t) => t.id === x.topicId)!.title}`),
      preview.freedMinutes && `${h(preview.freedMinutes)} freed by proven topics`,
    ].filter(Boolean).join(', ');
    await this.db.transaction(async (tx) => {
      const [old] = await tx.update(schedules).set({ status: 'superseded' }).where(and(eq(schedules.userId, userId), eq(schedules.goalId, id), eq(schedules.status, 'active'), eq(schedules.version, change.version))).returning({ id: schedules.id });
      if (!old) throw new AppError(409, 'PLAN_CHANGED', 'Your plan changed in the meantime. Look at it again, then decide.');
      await tx.update(goals).set(settings).where(and(eq(goals.userId, userId), eq(goals.id, id)));
      for (const x of change.extra ?? []) await tx.update(topics).set({ minutes: list.find((t) => t.id === x.topicId)!.minutes }).where(and(eq(topics.userId, userId), eq(topics.id, x.topicId)));
      const [s] = await tx.insert(schedules).values({ userId, goalId: id, version: change.version + 1, status: 'active', reason: reason ? reason[0]!.toUpperCase() + reason.slice(1) : 'Missed work spread over the days left' }).returning({ id: schedules.id });
      const rows = [
        ...goal.sessions.filter((x) => x.done).map(({ topicId, kind, day, minutes, done, doneOn }) => ({ topicId, kind, day, minutes, done, doneOn })),
        ...planned.map((p) => ({ topicId: goal.topics[p.topic]!.id, kind: p.kind, day: p.day, minutes: p.minutes, done: false, doneOn: null })),
      ].sort((a, b) => (a.day < b.day ? -1 : a.day > b.day ? 1 : 0));
      if (rows.length) await tx.insert(studySessions).values(rows.map((r, ordinal) => ({ userId, scheduleId: s!.id, ordinal, ...r })));
    });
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
  @Patch('goals/:id/pass-mark')
  async passMark(@Req() req: Request, @Param('id', ParseUUIDPipe) id: string, @Body() body: unknown) {
    return this.goals.setPassMark(await this.uid(req), id, parse(PassMark, body).passMark);
  }
  @Post('goals/:id/replan/preview')
  @HttpCode(200)
  async preview(@Req() req: Request, @Param('id', ParseUUIDPipe) id: string, @Body() body: unknown) {
    return (await this.goals.replanned(await this.uid(req), id, parse(Replan, body))).preview;
  }
  @Post('goals/:id/replan')
  @HttpCode(200)
  async replan(@Req() req: Request, @Param('id', ParseUUIDPipe) id: string, @Body() body: unknown) {
    return this.goals.replan(await this.uid(req), id, parse(Replan, body));
  }
  @Patch('sessions/:id')
  async done(@Req() req: Request, @Param('id', ParseUUIDPipe) id: string, @Body() body: unknown) {
    return this.goals.setDone(await this.uid(req), id, parse(z.strictObject({ done: z.boolean() }), body).done);
  }
}
