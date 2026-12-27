import { createHash } from 'node:crypto';
import { Controller, Delete, Inject, Injectable, Req, Res } from '@nestjs/common';
import { DEMOS, type DemoId, type Me } from '@doneloop/shared';
import { and, eq, inArray, isNull, lt } from 'drizzle-orm';
import type { Request, Response } from 'express';
import { PDFDocument, StandardFonts } from 'pdf-lib';
import { CONCEPTS, TESTS } from './concepts.ts';
import { PRACTICE } from './practice.ts';
import { CONFIG, type Config } from '../config.ts';
import { DB, type Db } from '../db/db.ts';
import { answers, checks, chunks, concepts, contacts, deliveries, documentPages, documents, evidence, goals, institutes, modelCalls, reminders, schedules, studySessions, tests, topics, users, type KeyedQuestion } from '../db/schema.ts';
import { chunk } from '../documents/text.ts';
import { AppError } from '../errors.ts';
import { fromTalk } from '../checks/checks.ts';
import { fromQuiz } from '../learner/learner.ts';
import { gaps, quizScore, talkScore, total } from '../checks/score.ts';
import { todayIn } from '../goals/goals.ts';
import { addDays, plan, remaining, type PlannedSession } from '../goals/scheduler.ts';
import { RunService } from '../runs/runs.ts';
import { EMBEDDING_DIMENSIONS } from '../sarvam/client.ts';
import { SarvamService } from '../sarvam/sarvam.ts';
import { hashPassword } from '../session/password.ts';
import { demoClass } from '../institutes/seed.ts';
import { SessionService, toMe } from '../session/session.ts';
import { ANSWERS, CHECKS, DOCUMENTS, GOAL, TOPICS } from './content.ts';

type Demo = DemoId | 'teacher';
interface Story {
  days: number;
  /** When the daily time went from 1 to 1.5 hours, if it did. */
  changed: number | null;
  skipped: number[];
  caughtUp: Record<number, number>;
}
/** Days after the start when nothing was studied. The last one is recent, so there is missed work to see. */
const STORIES: Record<DemoId, Story> = {
  asha: { days: 25, changed: 9, skipped: [4, 5, 13, 18, 23], caughtUp: { 13: 14, 18: 20 } },
  ravi: { days: 9, changed: null, skipped: [3, 4, 5, 7, 8], caughtUp: {} },
  meera: { days: 17, changed: 4, skipped: [], caughtUp: {} },
};
const PASS_MARK = 70;
const weekday = (day: string) => new Date(`${day}T00:00:00Z`).getUTCDay();
type Done = PlannedSession & { doneOn: string | null };

/** Plays the weeks forward with the real planner, so the history obeys the same rules as a real learner's. */
export function history(today: string, who: DemoId = 'asha') {
  const { days: DAYS, changed: CHANGED, skipped: SKIPPED, caughtUp: CAUGHT_UP } = STORIES[who];
  const start = addDays(today, -DAYS);
  // Today is always a study day, so there is something to do.
  const rest = (weekday(today) + 3) % 7;
  const studyDays = [0, 1, 2, 3, 4, 5, 6].filter((d) => d !== rest);
  const list = TOPICS.map(([, , minutes, requires]) => ({ minutes, requires: [...requires], passed: false }));
  const fresh = (p: PlannedSession[]): Done[] => p.map((s) => ({ ...s, doneOn: null }));
  const first = fresh(plan({ topics: list, dailyMinutes: 60, studyDays, start }));
  let now = first;
  for (let i = 0; i < DAYS; i++) {
    const day = addDays(start, i);
    if (i === CHANGED) {
      const { input } = remaining({ topics: list, sessions: now, done: now.map((s) => Boolean(s.doneOn)), today: day, dailyMinutes: 90, studyDays });
      now = [...now.filter((s) => s.doneOn), ...fresh(plan(input))].sort((a, b) => (a.day < b.day ? -1 : a.day > b.day ? 1 : 0));
    }
    if (!SKIPPED.includes(i)) for (const s of now) if (s.day === day) s.doneOn = day;
    for (const [missed, later] of Object.entries(CAUGHT_UP)) if (later === i) for (const s of now) if (s.day === addDays(start, Number(missed)) && !s.doneOn) s.doneOn = day;
  }
  const finished = TOPICS.map((_, t) => {
    const mine = now.filter((s) => s.topic === t && s.kind === 'learn');
    return mine.every((s) => s.doneOn) ? mine.reduce((max, s) => (s.doneOn! > max ? s.doneOn! : max), '') : null;
  });
  return { start, studyDays, first, now, finished };
}

/** Turns one written attempt into a stored check, scored by the real code. */
export function attempt(a: (typeof CHECKS)[number], cite: (document: number, page: number, quote: string) => KeyedQuestion['citation']) {
  const questions = a.questions.map((q, i): KeyedQuestion => {
    // The right answer sits in a different place each time.
    const turn = (i * 3 + a.topic + 1) % 4;
    return { about: q.about, question: q.question, why: q.why, options: q.options.map((_, k) => q.options[(k - turn + 4) % 4]!), correct: turn, citation: q.from ? cite(...q.from) : null };
  });
  const given = a.questions.map((q, i) => ({ choice: (q.choice + questions[i]!.correct) % 4, sure: q.sure }));
  const points = a.points.map(([point, covered, quote]) => ({ point, covered, quote }));
  const quiz = quizScore(questions, given);
  const talk = talkScore({ points });
  const score = total(quiz, talk);
  return {
    questions, answers: given, points: points.map((p) => p.point), results: { points, feedback: a.feedback }, quizScore: quiz, talkScore: talk, score, passed: score >= PASS_MARK, gaps: gaps(questions, given, { points }),
    turns: [{ from: 'you' as const, text: a.explain, spoken: a.spoken }, { from: 'student' as const, text: a.asked, spoken: false }, { from: 'you' as const, text: a.reply, spoken: a.spoken }],
  };
}

async function pdf(paper: (typeof DOCUMENTS)[number]): Promise<Buffer> {
  const doc = await PDFDocument.create();
  const [plain, bold] = [await doc.embedFont(StandardFonts.Helvetica), await doc.embedFont(StandardFonts.HelveticaBold)];
  for (const { title, text } of paper.pages) {
    const page = doc.addPage([595, 842]);
    page.drawText(title, { x: 56, y: 770, size: 20, font: bold });
    let y = 730;
    for (const t of text) {
      page.drawText(t, { x: 56, y, size: 12, lineHeight: 18, maxWidth: 480, font: plain });
      y -= 18 * (Math.ceil(plain.widthOfTextAtSize(t, 12) / 440) + 1);
    }
  }
  return Buffer.from(await doc.save());
}

const PIECES = DOCUMENTS.map((d) => chunk(d.pages.map((p, i) => ({ page: i + 1, blocks: [{ kind: 'section-title', text: p.title }, ...p.text.map((text) => ({ kind: 'paragraph', text }))] }))));

/** Matches no user, so only the shared budget counts. */
const NOBODY = '00000000-0000-0000-0000-000000000000';

@Injectable()
export class SampleService {
  /** The same text always has the same embeddings, so they are bought once. */
  private vectors: number[][] | null = null;

  constructor(
    @Inject(DB) private readonly db: Db,
    @Inject(RunService) private readonly runs: RunService,
    @Inject(SarvamService) private readonly sarvam: SarvamService,
    @Inject(CONFIG) private readonly config: Config,
  ) {}

  /** A visitor's own copy of a sample learner, or of the sample teacher with a class. */
  async open(who: Demo): Promise<string> {
    if (who !== 'teacher') return this.create(null, 'Asia/Kolkata', who);
    await this.tidy();
    return demoClass(this.db);
  }

  /** Which sample learner an address belongs to. None unless this server has them. */
  of(email: string | null): Demo | null {
    return (this.config.DEMO_PASSWORD && ([...Object.keys(DEMOS), 'teacher'] as Demo[]).find((who) => email === `${who}@example.com`)) || null;
  }

  private async embeddings(userId: string | null): Promise<number[][]> {
    const texts = PIECES.flat().map((c) => `${c.section}\n${c.content}`);
    if (!this.vectors) {
      try {
        await this.runs.guard(userId ?? NOBODY);
        this.vectors = await this.sarvam.client.embed('passage', texts, { onCall: this.sarvam.recorder(userId), timeoutMs: 8000 });
      } catch {
        // Word search still finds these documents without real embeddings.
        return texts.map(() => Array<number>(EMBEDDING_DIMENSIONS).fill(1));
      }
    }
    return this.vectors;
  }

  /** Makes a real account for each sample learner that does not have one yet. Existing ones keep their work and password. */
  async accounts(password: string): Promise<string[]> {
    const made: string[] = [];
    for (const who of Object.keys(DEMOS) as DemoId[]) {
      const email = `${who}@example.com`;
      const [u] = await this.db.insert(users).values({ displayName: DEMOS[who].name, email, passwordHash: await hashPassword(password), createdAt: new Date(Date.now() - (STORIES[who].days + 1) * 864e5) }).onConflictDoNothing().returning({ id: users.id });
      if (!u) continue;
      try {
        await this.create(u.id, 'Asia/Kolkata', who, true);
      } catch (e) {
        // An account without its data would never be filled in later.
        await this.db.delete(users).where(eq(users.id, u.id));
        throw e;
      }
      made.push(email);
    }
    // Only its password is used. Whoever signs in gets a class of their own.
    const [t] = await this.db.insert(users).values({ displayName: 'Demo teacher', email: 'teacher@example.com', passwordHash: await hashPassword(password) }).onConflictDoNothing().returning({ id: users.id });
    if (t) made.push('teacher@example.com');
    return made;
  }

  /** Builds a throwaway sample learner, or fills the visitor's own new account with the same history. */
  async create(visitor: string | null, timezone: string, who: DemoId = 'asha', account = false): Promise<string> {
    const { days: DAYS, changed: CHANGED } = STORIES[who];
    const today = todayIn(timezone);
    const ago = (n: number, hour = 14) => new Date(Math.min(Date.now(), Date.parse(`${addDays(today, -n)}T${String(hour).padStart(2, '0')}:00:00Z`)));
    const at = (day: string) => new Date(Math.min(Date.now(), Date.parse(`${day}T15:00:00Z`)));
    const h = history(today, who);
    if (!account) await this.tidy();
    const papers = DOCUMENTS.flatMap((d, i) => (d.daysAgo < DAYS || i === 0 ? [i] : []));
    const [vectors, files] = await Promise.all([this.embeddings(visitor), Promise.all(DOCUMENTS.map(pdf))]);
    return this.db.transaction(async (tx) => {
      const [u] = account ? [{ id: visitor! }] : await tx.insert(users).values({ displayName: DEMOS[who].name, sample: true, createdAt: ago(DAYS, 4) }).returning({ id: users.id });
      const userId = u!.id;
      const [g] = await tx.insert(goals).values({ userId, ...GOAL, dailyMinutes: CHANGED === null ? 60 : 90, studyDays: h.studyDays, deadline: addDays(today, CHANGED === null ? 48 : 30), timezone, passMark: PASS_MARK, status: 'active', createdAt: ago(DAYS, 4) }).returning({ id: goals.id });
      const goalId = g!.id;
      const saved = await tx.insert(topics).values(TOPICS.map(([title, objective, minutes, requires], position) => ({ userId, goalId, position, title, objective, minutes, requires: [...requires] }))).returning({ id: topics.id, position: topics.position });
      const topic = (n: number) => saved.find((t) => t.position === n)!.id;
      const only = { version: 1, status: 'active' as const, reason: 'First plan, approved by you', createdAt: ago(DAYS, 5), sessions: h.now };
      const versions = CHANGED === null ? [only] : [
        { version: 1, status: 'superseded' as const, reason: 'First plan, approved by you', createdAt: ago(DAYS, 5), sessions: h.first },
        { version: 2, status: 'active' as const, reason: 'Daily time from 1 h to 1.5 h', createdAt: ago(DAYS - CHANGED, 7), sessions: h.now },
      ];
      for (const { sessions, ...v } of versions) {
        const [s] = await tx.insert(schedules).values({ userId, goalId, ...v }).returning({ id: schedules.id });
        await tx.insert(studySessions).values(sessions.map((x, ordinal) => ({ userId, scheduleId: s!.id, topicId: topic(x.topic), ordinal, kind: x.kind, day: x.day, minutes: x.minutes, done: Boolean(x.doneOn), doneOn: x.doneOn })));
      }
      const known = CONCEPTS.map((c) => ({ ...c, ids: c.list.map(() => crypto.randomUUID() as string) }));
      const concept = ([t, place]: [number, number]) => known.find((c) => c.topic === t)!.ids[place]!;
      await tx.insert(concepts).values(known.flatMap((c) => c.list.map(({ name, idea, rests }, position) => ({ id: c.ids[position]!, userId, topicId: topic(c.topic), position, name, idea, requires: rests.map(concept) }))));
      const tagged = (questions: KeyedQuestion[]) => questions.map((q) => (TESTS[q.about] ? { ...q, conceptId: concept(TESTS[q.about]!) } : q));
      const seen: (typeof evidence.$inferInsert)[] = [];
      const learned = (attemptId: string, day: string, createdAt: Date, rows: { conceptId: string | undefined; source: 'quiz' | 'teach' | 'practice' | 'recall'; result: 'shown' | 'partly' | 'missing' | 'wrong'; quote?: string | null; misconception?: string | null }[]) =>
        seen.push(...rows.flatMap(({ conceptId, ...r }) => (conceptId ? [{ userId, attemptId, day, createdAt, conceptId, ...r }] : [])));
      const documentIds: string[] = [];
      let next = 0;
      for (const [i, d] of DOCUMENTS.entries()) {
        if (!papers.includes(i)) {
          next += PIECES[i]!.length;
          documentIds.push('');
          continue;
        }
        const [row] = await tx.insert(documents).values({ userId, name: d.name, folder: d.folder, mimeType: 'application/pdf', language: 'en-IN', sizeBytes: files[i]!.length, sha256: createHash('sha256').update(d.name).digest('hex'), content: files[i]!, pageCount: d.pages.length, status: 'ready', preview: PIECES[i]![0]!.content.slice(0, 260), createdAt: ago(Math.min(d.daysAgo, DAYS - 1)) }).returning({ id: documents.id });
        documentIds.push(row!.id);
        await tx.insert(documentPages).values(d.pages.map((p, k) => ({ userId, documentId: row!.id, page: k + 1, blocks: [{ kind: 'section-title', text: p.title }, ...p.text.map((text) => ({ kind: 'paragraph', text }))] })));
        await tx.insert(chunks).values(PIECES[i]!.map((c) => ({ userId, documentId: row!.id, ...c, embedding: vectors[next++]! })));
      }
      const cite = (document: number, page: number, quote: string) => ({ documentId: documentIds[document]!, documentName: DOCUMENTS[document]!.name, page, quote });
      await tx.insert(answers).values(ANSWERS.filter((a) => a.daysAgo < DAYS && a.parts.every((p) => papers.includes(p[1]))).map((a) => ({ userId, question: a.question, grounding: a.parts.length ? ('grounded' as const) : ('not_found' as const), parts: a.parts.map(([text, d, p, q]) => ({ text, citation: cite(d, p, q) })), createdAt: ago(a.daysAgo) })));
      const proven = CHECKS.flatMap((c) => {
        const studied = h.finished[c.topic];
        const day = studied ? addDays(studied, c.daysAfter) : null;
        if (!day || day > today || !c.questions.every((q) => !q.from || papers.includes(q.from[0]))) return [];
        const made = attempt(c, cite);
        const row = { id: crypto.randomUUID() as string, userId, topicId: topic(c.topic), status: 'finished' as const, passMark: PASS_MARK, ...made, questions: tagged(made.questions), conceptIds: known.find((k) => k.topic === c.topic)!.ids, finishedOn: day, createdAt: at(day) };
        learned(row.id, day, row.createdAt, [...fromQuiz(row.questions, row.answers, 'quiz'), ...fromTalk({ conceptIds: row.conceptIds, twist: null }, row.results)]);
        return [row];
      });
      if (proven.length) await tx.insert(checks).values(proven);
      if (who !== 'ravi') {
        const made = PRACTICE.map(({ topic: n, ...q }, i) => ({ q: { ...attempt({ ...CHECKS[0]!, topic: i, questions: [q] }, cite) }, topicId: topic(n) }));
        const questions = made.map(({ q, topicId }) => ({ ...tagged(q.questions)[0]!, topicId }));
        const given = made.map(({ q }) => q.answers[0]!);
        const id = crypto.randomUUID() as string;
        await tx.insert(tests).values({ id, userId, goalId, status: 'finished', topicIds: [...new Set(questions.map((q) => q.topicId))], leftOut: [], questions, answers: given, score: quizScore(questions, given), finishedOn: addDays(today, -4), createdAt: ago(4) });
        learned(id, addDays(today, -4), ago(4), fromQuiz(questions, given, 'practice'));
      }
      if (seen.length) await tx.insert(evidence).values(seen);
      await tx.insert(reminders).values({ userId, time: '19:00', timezone, weekly: true, stopToken: `sample-${userId}` });
      // An account can really be reminded, and this address belongs to nobody, so it gets no contact.
      if (account) return userId;
      await tx.insert(contacts).values({ userId, channel: 'email', address: `${who}@example.com`, verified: true, on: true });
      await tx.insert(deliveries).values([1, 2, 3, 4, 5].map((n) => ({ userId, channel: 'email' as const, day: addDays(today, -n), status: n === 4 ? ('failed' as const) : ('sent' as const), error: n === 4 ? 'The mail server did not accept the message.' : null, createdAt: ago(n, 13) })));
      return userId;
    });
  }

  /** AI spending stays on the books when a sample is thrown away. */
  async remove(ids: string[], owner: string | null) {
    if (!ids.length) return;
    // A demo teacher goes together with their whole class.
    const classes = (await this.db.selectDistinct({ id: institutes.id }).from(institutes).innerJoin(users, eq(users.instituteId, institutes.id)).where(and(inArray(users.id, ids), eq(institutes.visitor, true)))).map((i) => i.id);
    const pupils = classes.length ? await this.db.select({ id: users.id }).from(users).where(and(inArray(users.instituteId, classes), eq(users.sample, true))) : [];
    const all = [...new Set([...ids, ...pupils.map((u) => u.id)])];
    await this.db.transaction(async (tx) => {
      await tx.update(modelCalls).set({ userId: owner }).where(inArray(modelCalls.userId, all));
      await tx.delete(users).where(and(inArray(users.id, all), eq(users.sample, true)));
      if (classes.length) await tx.delete(institutes).where(and(inArray(institutes.id, classes), eq(institutes.visitor, true)));
    });
  }
  async tidy() {
    // A visit lasts a day.
    const teachers = await this.db.select({ id: users.id }).from(users).innerJoin(institutes, eq(institutes.id, users.instituteId)).where(and(eq(institutes.visitor, true), eq(users.role, 'admin'), lt(users.createdAt, new Date(Date.now() - 2 * 864e5))));
    const old = await this.db.select({ id: users.id }).from(users).innerJoin(goals, eq(goals.userId, users.id)).where(and(eq(users.sample, true), isNull(users.instituteId), lt(users.createdAt, new Date(Date.now() - (STORIES.asha.days + 2) * 864e5))));
    await this.remove([...old, ...teachers].map((u) => u.id), null);
  }
}

@Controller('api/v1/sample')
export class SampleController {
  constructor(
    @Inject(SampleService) private readonly sample: SampleService,
    @Inject(SessionService) private readonly sessions: SessionService,
  ) {}
  @Delete()
  async close(@Req() req: Request, @Res({ passthrough: true }) res: Response): Promise<{ me: Me | null }> {
    const user = await this.sessions.require(req, ['learner', 'admin']);
    if (!user.sample) throw new AppError(409, 'INVALID_STATE', 'You are already in your own work.');
    const mine = await this.sessions.home(req, res);
    await this.sample.remove([user.id], mine?.id ?? null);
    return { me: mine ? toMe(mine) : null };
  }
}
