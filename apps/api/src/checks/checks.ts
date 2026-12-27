import { Body, Controller, Get, HttpCode, Inject, Injectable, Param, ParseUUIDPipe, Post, Req } from '@nestjs/common';
import { Explain, FIRST_ANSWER, LANGUAGES, QuizAnswers, StartCheck, Talk, WRAP_FROM, type Check, type Lesson } from '@doneloop/shared';
import { and, asc, eq, inArray } from 'drizzle-orm';
import type { Request } from 'express';
import { DB, type Db } from '../db/db.ts';
import { checks } from '../db/schema.ts';
import { DocumentService } from '../documents/documents.ts';
import { unmark } from '../documents/text.ts';
import { AppError, parse } from '../errors.ts';
import { GoalService } from '../goals/goals.ts';
import { fromQuiz, LearnerService } from '../learner/learner.ts';
import { RunService } from '../runs/runs.ts';
import { SarvamError } from '../sarvam/client.ts';
import { SarvamService } from '../sarvam/sarvam.ts';
import { SessionService } from '../session/session.ts';
import { askBack, interview, markTalk, nextIdea, plantMistake, plot, readDrawing, secondOpinion, setScene, teach, untag, writeLong, type Drawn } from './examiner.ts';
import type { Result } from '../learner/understanding.ts';
import { gaps, quizScore, talkScore, total } from './score.ts';

type Row = typeof checks.$inferSelect;
type Results = NonNullable<Row['results']>;
export const humanOf = (c: Row): Check['human'] =>
  c.reviewer ? { state: 'done', path: null, by: c.reviewer.name, on: c.reviewer.on, note: c.reviewer.note || null, aiScore: c.reviewer.aiScore, changed: changes(c.reviewer.before, c.results!) }
    : c.reviewToken ? { state: 'waiting', path: `/review/${c.reviewToken}`, by: null, on: null, note: null, aiScore: null, changed: 0 } : null;
const changes = (a: Results, b: Results) => a.points.filter((p, i) => p.covered !== b.points[i]?.covered).length + Number(a.corrected?.covered !== b.corrected?.covered) + Number(a.applied?.covered !== b.applied?.covered);
/** What each part of the explaining half showed about its concept. */
export const fromTalk = (c: Pick<Row, 'conceptIds' | 'twist'>, r: Results) => {
  const result = { yes: 'shown', partly: 'partly', no: 'missing' } as const;
  return [
    ...r.points.map((p, i) => ({ conceptId: c.conceptIds[i], source: 'teach' as const, result: result[p.covered] as Result, quote: p.quote })),
    ...(r.corrected && c.twist ? [{ conceptId: c.conceptIds[c.twist.point], source: 'teach' as const, result: result[r.corrected.covered] as Result, quote: r.corrected.quote }] : []),
  ];
};
/** Everything that would give an answer away stays out until the check is finished. */
export function toCheck(c: Row): Check {
  const over = c.status === 'finished';
  return {
    id: c.id, topicId: c.topicId, status: c.status, passMark: c.passMark, turns: c.turns.map(({ from, text, spoken }) => ({ from, text, spoken })), createdAt: c.createdAt.toISOString(), finishedOn: c.finishedOn,
    questions: c.questions.map(({ about, question, options }) => ({ about: over ? about : '', question, options })),
    quizScore: over ? c.quizScore : null, talkScore: c.talkScore, score: c.score, passed: c.passed, gaps: over ? c.gaps : [],
    asks: !c.turns.length ? 'explain' : c.scene ? 'apply' : c.turns.length > 2 ? 'more' : 'reply', draw: over ? null : (c.scene?.draw ?? null), human: humanOf(c),
    fromDocuments: c.questions.some((q) => q.citation),
    review: over && c.answers && c.results ? { questions: c.questions.map((q, i) => ({ ...q, choice: c.answers![i]!.choice, sure: c.answers![i]!.sure })), ...c.results } : null,
  };
}

@Injectable()
export class CheckService {
  /** One request at a time per topic or check, so a double click cannot pay for the same work twice. */
  private readonly busy = new Set<string>();

  constructor(
    @Inject(DB) private readonly db: Db,
    @Inject(GoalService) private readonly goals: GoalService,
    @Inject(DocumentService) private readonly documents: DocumentService,
    @Inject(RunService) private readonly runs: RunService,
    @Inject(SarvamService) private readonly sarvam: SarvamService,
    @Inject(LearnerService) private readonly learner: LearnerService,
  ) {}

  async list(userId: string): Promise<Check[]> {
    const goal = await this.goals.current(userId);
    if (!goal) return [];
    const rows = await this.db.select().from(checks).where(and(eq(checks.userId, userId), inArray(checks.topicId, goal.topics.map((t) => t.id)))).orderBy(asc(checks.createdAt));
    return rows.map(toCheck);
  }

  private async subject(userId: string, topicId: string) {
    const goal = await this.goals.current(userId);
    const topic = goal?.topics.find((t) => t.id === topicId);
    if (!goal || !topic) throw new AppError(404, 'NOT_FOUND', 'That topic is not in your plan.');
    if (goal.status !== 'active') throw new AppError(409, 'INVALID_STATE', 'Approve your plan first. Then you can prove its topics.');
    return { goal, topic, subject: { title: topic.title, objective: topic.objective, goal: goal.title } };
  }
  private async alone<T>(key: string, work: () => Promise<T>): Promise<T> {
    if (this.busy.has(key)) throw new AppError(409, 'IN_PROGRESS', 'This is already being worked on. Give it a moment.', true);
    this.busy.add(key);
    try {
      return await work();
    } finally {
      this.busy.delete(key);
    }
  }

  /** Continues an unfinished check, or writes a new one with different questions. */
  start(userId: string, topicId: string, size: number): Promise<Check> {
    return this.alone(topicId, async () => {
      const { goal, topic, subject } = await this.subject(userId, topicId);
      const before = await this.db.select().from(checks).where(and(eq(checks.userId, userId), eq(checks.topicId, topicId))).orderBy(asc(checks.createdAt));
      const open = before.find((c) => c.status !== 'finished');
      if (open) return toCheck(open);
      await this.runs.guard(userId);
      return this.runs.run(userId, 'Write a topic check', async (ctx) => {
        const [sources, concepts, known] = await Promise.all([this.documents.passages(userId, `${subject.title}. ${subject.objective}`, ctx), this.learner.of(userId, goal.title, goal.topics, topic, ctx), this.learner.standing(userId)]);
        const weak = new Set(known.filter((c) => c.state === 'weak').map((c) => c.id));
        const used = before.flatMap((c) => c.questions).slice(-40);
        const paper = await ctx.step('Write questions and solve them again without the key', () => writeLong(this.sarvam.client, subject, sources, used, { onCall: ctx.onCall }, size, concepts.map(({ id, idea }) => ({ id, idea, weak: weak.has(id) }))), (p) => `${p.questions.length} questions agreed`);
        const [row] = await this.db.insert(checks).values({ userId, topicId, passMark: goal.passMark, ...paper }).returning();
        return toCheck(row!);
      });
    });
  }

  private async mine(userId: string, id: string): Promise<Row> {
    const [row] = await this.db.select().from(checks).where(and(eq(checks.userId, userId), eq(checks.id, id)));
    if (!row) throw new AppError(404, 'NOT_FOUND', 'That check no longer exists.');
    return row;
  }

  async quiz(userId: string, id: string, { answers }: QuizAnswers): Promise<Check> {
    const c = await this.mine(userId, id);
    if (answers.length !== c.questions.length) throw new AppError(400, 'VALIDATION_FAILED', 'Answer every question first.');
    const [row] = await this.db.update(checks).set({ answers, quizScore: quizScore(c.questions, answers), status: 'talk' }).where(and(eq(checks.userId, userId), eq(checks.id, id), eq(checks.status, 'quiz'))).returning();
    if (!row) throw new AppError(409, 'INVALID_STATE', 'You already answered this quiz.');
    return toCheck(row);
  }

  /** An interview: the learner explains, answers a student who has got something wrong, defines and reasons, and then uses the topic in a real situation. */
  talk(userId: string, id: string, { text, spoken, drawing, wrap }: Talk): Promise<Check> {
    return this.alone(id, async () => {
      const c = await this.mine(userId, id);
      if (c.status !== 'talk') throw new AppError(409, 'INVALID_STATE', c.status === 'quiz' ? 'Finish the quiz first.' : 'This check is already finished.');
      if (!c.turns.length && text.length < FIRST_ANSWER) throw new AppError(400, 'VALIDATION_FAILED', 'Say a little more, at least a sentence or two.');
      const { goal, subject } = await this.subject(userId, c.topicId);
      await this.runs.guard(userId);
      const turns: Row['turns'] = [...c.turns, { from: 'you', text, spoken }];
      const save = async (v: Partial<Row>) => toCheck((await this.db.update(checks).set({ turns, ...v }).where(eq(checks.id, id)).returning())[0]!);
      if (!c.turns.length) {
        const reply = await this.runs.run(userId, 'AI student', async (ctx) => {
          // The name of this step must not give the game away while the check is open.
          const planted = await ctx.step('Answer back as a student', () => plantMistake(this.sarvam.client, subject, c.points, turns, { onCall: ctx.onCall })).catch((e: unknown) => {
            if (e instanceof SarvamError) return null;
            throw e;
          });
          if (planted) return planted;
          const says = await ctx.step('Ask one question back', () => askBack(this.sarvam.client, subject, c.points, turns, { onCall: ctx.onCall })).catch((e: unknown) => {
            // The learner's explanation is worth more than a perfect question, so a plain one stands in.
            if (e instanceof SarvamError) return 'Can you give me one real example, and say what could go wrong?';
            throw e;
          });
          return { says, twist: null };
        });
        turns.push({ from: 'student', text: reply.says.trim().slice(0, 400).toWellFormed(), spoken: false });
        return save({ twist: reply.twist });
      }
      // As many questions as it takes: each idea that is not clear yet gets one, unless the learner asks for the last question.
      if (!c.scene && !(wrap && c.turns.filter((t) => t.from === 'you').length >= WRAP_FROM)) {
        const weak = new Set(c.questions.flatMap((q, i) => (q.conceptId && (c.answers![i]!.choice !== q.correct || c.answers![i]!.sure === 1) ? [c.conceptIds.indexOf(q.conceptId)] : [])));
        // The student's first line is the mistake, not a question about an idea.
        const asked = turns.filter((t) => t.from === 'student').slice(1).map((t) => t.idea ?? -1);
        const next = await this.runs.run(userId, 'Interview', async (ctx) => {
          const heard = await ctx.step('See which ideas are clear so far', () => secondOpinion(this.sarvam.client, subject, c.points, turns, null, { onCall: ctx.onCall }), () => 'Done').catch((e: unknown) => {
            if (e instanceof SarvamError) return null;
            throw e;
          });
          const pick = nextIdea(c.points.length, heard, weak, asked);
          return pick && { idea: pick.idea, says: await ctx.step('Ask the next question', () => interview(this.sarvam.client, subject, c.points[pick.idea]!, pick.again, turns, asked.length, { onCall: ctx.onCall })) };
        });
        if (next) {
          turns.push({ from: 'student', text: next.says.trim().slice(0, 400).toWellFormed(), spoken: false, idea: next.idea });
          return save({});
        }
      }
      if (!c.scene) {
        const scene = await this.runs.run(userId, 'AI student', (ctx) => ctx.step('Think of a real situation', () => setScene(this.sarvam.client, subject, turns, { onCall: ctx.onCall }))).catch((e: unknown) => {
          // Without a situation the check ends here, and the score leaves that part out.
          if (e instanceof SarvamError) return null;
          throw e;
        });
        if (scene) {
          turns.push({ from: 'student', text: scene.situation.trim(), spoken: false });
          return save({ scene: { situation: scene.situation.trim(), draw: scene.draw?.trim() || null } });
        }
      }
      const situation = c.scene?.situation ?? null;
      const results = await this.runs.run(userId, 'Review an explanation', async (ctx) => {
        let drawn: Drawn | null = null;
        if (situation && drawing?.shapes) {
          // The words and arrows come from the board itself, so a drawing still counts when the picture cannot be read.
          const seen = drawing.image ? await ctx.step('Look at the drawing', () => readDrawing(this.sarvam.client, situation, drawing.image!, { onCall: ctx.onCall }), (s) => s.slice(0, 300)).catch((e: unknown) => {
            if (e instanceof SarvamError) return null;
            throw e;
          }) : null;
          drawn = { labels: drawing.labels, arrows: drawing.arrows, seen };
        }
        const sure = await ctx.step('Ask a second model how sure it is', () => secondOpinion(this.sarvam.client, subject, c.points, turns, c.twist, { onCall: ctx.onCall }), (r) => r.map((n) => `${Math.round(n * 100)}%`).join(', ')).catch((e: unknown) => {
          // The review stands on the learner's own words, so it goes on without this.
          if (e instanceof SarvamError) return null;
          throw e;
        });
        return ctx.step('Find each idea in the learner\'s words', () => markTalk(this.sarvam.client, subject, c.points, turns, { twist: c.twist, situation, drawing: drawn }, sure, { onCall: ctx.onCall }), (r) => `${r.points.filter((p) => p.covered === 'yes').length} of ${r.points.length} ideas shown`);
      });
      const talked = talkScore(results);
      const score = total(c.quizScore!, talked);
      const saved = await save({ status: 'finished', results, talkScore: talked, score, passed: score >= c.passMark, gaps: gaps(c.questions, c.answers!, results), finishedOn: goal.today });
      await this.learner.record(userId, id, goal.today, [
        ...fromQuiz(c.questions, c.answers!, 'quiz'),
        ...fromTalk(c, results),
      ]);
      return saved;
    });
  }

  async explain(userId: string, { topicId, about, language }: Explain): Promise<Lesson> {
    const { subject } = await this.subject(userId, topicId);
    await this.runs.guard(userId);
    return this.runs.run(userId, 'Explain a topic', async (ctx) => {
      const [sources, learner] = await Promise.all([this.documents.passages(userId, `${subject.title}. ${about ?? subject.objective}`, ctx), this.learner.context(userId)]);
      const text = untag(await ctx.step('Write the explanation', () => teach(this.sarvam.client, subject, about, LANGUAGES[language], sources, learner, { onCall: ctx.onCall })));
      // A lesson is complete without a chart, so a failure here only leaves it out.
      const chart = await ctx.step('See whether a chart helps', () => plot(this.sarvam.client, subject, text, { onCall: ctx.onCall }), (c) => (c ? c.title : 'Not for this idea')).catch((e: unknown) => {
        if (e instanceof SarvamError) return null;
        throw e;
      });
      const read = sources.slice(0, 3).map((s) => ({ documentId: s.documentId, documentName: s.documentName, page: s.page, quote: s.content.slice(0, 180) }));
      return { text: unmark(text), chart, read };
    });
  }
}

@Controller('api/v1/checks')
export class CheckController {
  constructor(
    @Inject(CheckService) private readonly checks: CheckService,
    @Inject(SessionService) private readonly sessions: SessionService,
  ) {}
  private async uid(req: Request) {
    return (await this.sessions.require(req)).id;
  }
  @Get()
  async list(@Req() req: Request) {
    return { items: await this.checks.list(await this.uid(req)) };
  }
  @Post()
  @HttpCode(200)
  async start(@Req() req: Request, @Body() body: unknown) {
    const userId = await this.uid(req);
    const { topicId, size } = parse(StartCheck, body);
    return this.checks.start(userId, topicId, size);
  }
  @Post('explain')
  @HttpCode(200)
  async explain(@Req() req: Request, @Body() body: unknown) {
    return this.checks.explain(await this.uid(req), parse(Explain, body));
  }
  @Post(':id/quiz')
  @HttpCode(200)
  async quiz(@Req() req: Request, @Param('id', ParseUUIDPipe) id: string, @Body() body: unknown) {
    return this.checks.quiz(await this.uid(req), id, parse(QuizAnswers, body));
  }
  @Post(':id/talk')
  @HttpCode(200)
  async talk(@Req() req: Request, @Param('id', ParseUUIDPipe) id: string, @Body() body: unknown) {
    return this.checks.talk(await this.uid(req), id, parse(Talk, body));
  }
}
