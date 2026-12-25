import { Body, Controller, Get, HttpCode, Inject, Injectable, Param, ParseUUIDPipe, Post, Req } from '@nestjs/common';
import { StartTest, TestAnswers, type TopicTest } from '@doneloop/shared';
import { and, asc, eq } from 'drizzle-orm';
import type { Request } from 'express';
import { DB, type Db } from '../db/db.ts';
import { checks, tests } from '../db/schema.ts';
import { DocumentService } from '../documents/documents.ts';
import { AppError, parse } from '../errors.ts';
import { GoalService } from '../goals/goals.ts';
import { fromQuiz, LearnerService } from '../learner/learner.ts';
import { RunService } from '../runs/runs.ts';
import { SarvamError } from '../sarvam/client.ts';
import { SarvamService } from '../sarvam/sarvam.ts';
import { SessionService } from '../session/session.ts';
import { writeCheck } from './examiner.ts';
import { quizScore } from './score.ts';

export function toTest(t: typeof tests.$inferSelect): TopicTest {
  const over = t.status === 'finished' && t.answers;
  return {
    id: t.id, status: t.status, topicIds: t.topicIds, leftOut: t.leftOut, recall: t.recall, score: t.score, createdAt: t.createdAt.toISOString(), finishedOn: t.finishedOn,
    questions: t.questions.map(({ topicId, about, question, options }) => ({ topicId, about: over ? about : '', question, options })),
    review: over ? t.questions.map((q, i) => ({ ...q, choice: t.answers![i]!.choice, sure: t.answers![i]!.sure })) : null,
  };
}

@Injectable()
export class TestService {
  private readonly busy = new Set<string>();
  constructor(
    @Inject(DB) private readonly db: Db,
    @Inject(GoalService) private readonly goals: GoalService,
    @Inject(DocumentService) private readonly documents: DocumentService,
    @Inject(RunService) private readonly runs: RunService,
    @Inject(SarvamService) private readonly sarvam: SarvamService,
    @Inject(LearnerService) private readonly learner: LearnerService,
  ) {}

  async list(userId: string): Promise<TopicTest[]> {
    const goal = await this.goals.current(userId);
    if (!goal) return [];
    return (await this.db.select().from(tests).where(and(eq(tests.userId, userId), eq(tests.goalId, goal.id))).orderBy(asc(tests.createdAt))).map(toTest);
  }

  /** Writes questions for each topic side by side. Starting a new test replaces an unfinished one of the same sort. */
  async start(userId: string, { topicIds, perTopic, recall = false }: StartTest): Promise<TopicTest> {
    const goal = await this.goals.current(userId);
    const picked = [...new Set(topicIds)].map((id) => goal?.topics.find((t) => t.id === id));
    if (!goal || picked.some((t) => !t)) throw new AppError(404, 'NOT_FOUND', 'One of those topics is not in your plan.');
    if (goal.status !== 'active') throw new AppError(409, 'INVALID_STATE', 'Approve your plan first.');
    if (recall) {
      // An unfinished recall check on this topic goes on. Writing another would only cost more.
      const [open] = await this.db.select().from(tests).where(and(eq(tests.userId, userId), eq(tests.goalId, goal.id), eq(tests.status, 'open'), eq(tests.recall, true)));
      if (open && open.topicIds[0] === topicIds[0]) return toTest(open);
    }
    if (this.busy.has(userId)) throw new AppError(409, 'IN_PROGRESS', 'Your test is already being written. Give it a moment.', true);
    this.busy.add(userId);
    try {
      await this.runs.guard(userId);
      const [oldChecks, oldTests] = await Promise.all([this.db.select({ topicId: checks.topicId, questions: checks.questions }).from(checks).where(eq(checks.userId, userId)), this.db.select({ questions: tests.questions }).from(tests).where(eq(tests.userId, userId))]);
      return await this.runs.run(userId, recall ? 'Write a recall check' : 'Write a test', async (ctx) => {
        const papers = await Promise.all(picked.map(async (t) => {
          const topic = t!;
          const used = [...oldChecks.filter((c) => c.topicId === topic.id).flatMap((c) => c.questions), ...oldTests.flatMap((x) => x.questions.filter((q) => q.topicId === topic.id))].slice(-12);
          try {
            const [sources, concepts] = await Promise.all([this.documents.passages(userId, `${topic.title}. ${topic.objective}`, ctx), this.learner.of(userId, goal.title, goal.topics, topic, ctx)]);
            const paper = await ctx.step(`Write and solve questions, topic ${topic.position + 1}`, () => writeCheck(this.sarvam.client, { title: topic.title, objective: topic.objective, goal: goal.title }, sources, used, { onCall: ctx.onCall }, perTopic, concepts.map(({ id, idea }) => ({ id, idea, weak: false }))), (p) => `${p.questions.length} questions agreed`);
            return { id: topic.id, questions: paper.questions.map((q) => ({ ...q, topicId: topic.id })) };
          } catch (e) {
            // One topic that fails must not lose the others.
            if (e instanceof SarvamError || e instanceof AppError) return { id: topic.id, questions: [] };
            throw e;
          }
        }));
        const good = papers.filter((p) => p.questions.length);
        if (!good.length) throw new AppError(502, 'TEST_FAILED', 'The AI could not write questions we trust. Try again.', true);
        const row = await this.db.transaction(async (tx) => {
          await tx.delete(tests).where(and(eq(tests.userId, userId), eq(tests.goalId, goal.id), eq(tests.status, 'open'), eq(tests.recall, recall)));
          const [r] = await tx.insert(tests).values({ userId, goalId: goal.id, recall, topicIds: good.map((p) => p.id), leftOut: papers.filter((p) => !p.questions.length).map((p) => p.id), questions: good.flatMap((p) => p.questions) }).returning();
          return r!;
        });
        return toTest(row);
      });
    } finally {
      this.busy.delete(userId);
    }
  }

  async finish(userId: string, id: string, { answers }: TestAnswers): Promise<TopicTest> {
    const mine = and(eq(tests.userId, userId), eq(tests.id, id));
    const [t] = await this.db.select().from(tests).where(mine);
    if (!t) throw new AppError(404, 'NOT_FOUND', 'That test no longer exists.');
    if (answers.length !== t.questions.length) throw new AppError(400, 'VALIDATION_FAILED', 'Answer every question first.');
    const goal = await this.goals.current(userId);
    const [row] = await this.db.update(tests).set({ answers, score: quizScore(t.questions, answers), status: 'finished', finishedOn: goal?.today }).where(and(mine, eq(tests.status, 'open'))).returning();
    if (!row) throw new AppError(409, 'INVALID_STATE', 'This test is already finished.');
    if (goal) await this.learner.record(userId, id, goal.today, fromQuiz(t.questions, answers, t.recall ? 'recall' : 'practice'));
    return toTest(row);
  }
}

@Controller('api/v1/tests')
export class TestController {
  constructor(
    @Inject(TestService) private readonly tests: TestService,
    @Inject(SessionService) private readonly sessions: SessionService,
  ) {}
  @Get()
  async list(@Req() req: Request) {
    return { items: await this.tests.list((await this.sessions.require(req)).id) };
  }
  @Post()
  @HttpCode(200)
  async start(@Req() req: Request, @Body() body: unknown) {
    return this.tests.start((await this.sessions.require(req)).id, parse(StartTest, body));
  }
  @Post(':id/answers')
  @HttpCode(200)
  async finish(@Req() req: Request, @Param('id', ParseUUIDPipe) id: string, @Body() body: unknown) {
    return this.tests.finish((await this.sessions.require(req)).id, id, parse(TestAnswers, body));
  }
}
