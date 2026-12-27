import { randomBytes } from 'node:crypto';
import { Body, Controller, Get, HttpCode, Inject, Injectable, Param, ParseUUIDPipe, Post, Req } from '@nestjs/common';
import { AskReview, SaveReview, type Check, type ReviewSheet } from '@doneloop/shared';
import { and, eq, isNull } from 'drizzle-orm';
import type { Request } from 'express';
import { DB, type Db } from '../db/db.ts';
import { checks, evidence, topics, users } from '../db/schema.ts';
import { AppError, parse } from '../errors.ts';
import { GoalService } from '../goals/goals.ts';
import { LearnerService } from '../learner/learner.ts';
import { ANYONE, SessionService } from '../session/session.ts';
import { fromTalk, toCheck } from './checks.ts';
import { gaps, talkScore, total } from './score.ts';

/** One person, chosen by the learner, can look at the AI marks of one check. What they decide is final. */
@Injectable()
export class ReviewService {
  constructor(
    @Inject(DB) private readonly db: Db,
    @Inject(GoalService) private readonly goals: GoalService,
    @Inject(LearnerService) private readonly learner: LearnerService,
  ) {}

  /** Makes the private address, or takes it back. */
  async ask(userId: string, id: string, on: boolean): Promise<Check> {
    const mine = and(eq(checks.userId, userId), eq(checks.id, id));
    const [c] = await this.db.select().from(checks).where(mine);
    if (!c) throw new AppError(404, 'NOT_FOUND', 'That check no longer exists.');
    if (c.status !== 'finished') throw new AppError(409, 'INVALID_STATE', 'Finish the check first.');
    if (c.reviewer) throw new AppError(409, 'INVALID_STATE', 'A person has already reviewed this check.');
    const [row] = await this.db.update(checks).set({ reviewToken: on ? (c.reviewToken ?? randomBytes(24).toString('base64url')) : null }).where(and(mine, isNull(checks.reviewer))).returning();
    if (!row) throw new AppError(409, 'INVALID_STATE', 'A person has already reviewed this check.');
    return toCheck(row);
  }

  private async open(token: string) {
    const [row] = await this.db
      .select({ check: checks, topic: topics.title, objective: topics.objective, learner: users.displayName })
      .from(checks).innerJoin(topics, eq(topics.id, checks.topicId)).innerJoin(users, eq(users.id, checks.userId))
      .where(eq(checks.reviewToken, token));
    if (!row) throw new AppError(404, 'NOT_FOUND', 'This review link no longer works. Ask the learner for a new one.');
    return row;
  }
  async sheet(userId: string, token: string): Promise<ReviewSheet> {
    const { check: c, topic, objective, learner } = await this.open(token);
    return { learner, topic, objective, passMark: c.passMark, quizScore: c.quizScore!, score: c.score!, done: Boolean(c.reviewer), mine: c.userId === userId, turns: toCheck(c).turns, review: toCheck(c).review! };
  }

  async decide(reviewer: { id: string; displayName: string; sample: boolean }, token: string, given: SaveReview): Promise<ReviewSheet> {
    const { check: c } = await this.open(token);
    if (c.userId === reviewer.id) throw new AppError(403, 'FORBIDDEN', 'Someone else has to review this. Send them the link.');
    if (reviewer.sample) throw new AppError(403, 'FORBIDDEN', 'Sign in with your own account to review.');
    const before = c.results!;
    if (given.points.length !== before.points.length || Boolean(given.corrected) !== Boolean(before.corrected) || Boolean(given.applied) !== Boolean(before.applied)) throw new AppError(400, 'VALIDATION_FAILED', 'Decide every mark first.');
    const results = {
      ...before,
      points: before.points.map((p, i) => ({ ...p, covered: given.points[i]! })),
      corrected: before.corrected && { ...before.corrected, covered: given.corrected! },
      applied: before.applied && { ...before.applied, covered: given.applied! },
    };
    const talked = talkScore(results);
    const score = total(c.quizScore!, talked);
    const today = (await this.goals.current(c.userId))?.today ?? new Date().toISOString().slice(0, 10);
    const [row] = await this.db.update(checks)
      .set({ results, talkScore: talked, score, passed: score >= c.passMark, gaps: gaps(c.questions, c.answers!, results), reviewer: { id: reviewer.id, name: reviewer.displayName, on: today, note: given.note, aiScore: c.score!, before } })
      .where(and(eq(checks.id, c.id), eq(checks.reviewToken, token), isNull(checks.reviewer))).returning();
    if (!row) throw new AppError(409, 'INVALID_STATE', 'This check was already reviewed.');
    // The record of understanding follows the final marks, and keeps its place in time.
    const old = await this.db.delete(evidence).where(and(eq(evidence.userId, c.userId), eq(evidence.attemptId, c.id), eq(evidence.source, 'teach'))).returning({ at: evidence.createdAt });
    await this.learner.record(c.userId, c.id, c.finishedOn ?? today, fromTalk(c, results), old[0]?.at);
    return this.sheet(reviewer.id, token);
  }
}

@Controller('api/v1')
export class ReviewController {
  constructor(
    @Inject(ReviewService) private readonly reviews: ReviewService,
    @Inject(SessionService) private readonly sessions: SessionService,
  ) {}
  @Post('checks/:id/review')
  @HttpCode(200)
  async ask(@Req() req: Request, @Param('id', ParseUUIDPipe) id: string, @Body() body: unknown) {
    return this.reviews.ask((await this.sessions.require(req, ANYONE)).id, id, parse(AskReview, body).on);
  }
  @Get('reviews/:token')
  async sheet(@Req() req: Request, @Param('token') token: string) {
    return this.reviews.sheet((await this.sessions.require(req, ANYONE)).id, token);
  }
  @Post('reviews/:token')
  @HttpCode(200)
  async decide(@Req() req: Request, @Param('token') token: string, @Body() body: unknown) {
    return this.reviews.decide(await this.sessions.require(req, ANYONE), token, parse(SaveReview, body));
  }
}
