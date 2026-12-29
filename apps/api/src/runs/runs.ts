import { AsyncLocalStorage } from 'node:async_hooks';
import { Inject, Injectable } from '@nestjs/common';
import type { Fault, RunCosts, RunDetail, RunInfo } from '@doneloop/shared';
import { and, asc, count, desc, eq, gt, inArray, sql, type SQL } from 'drizzle-orm';
import { DB, type Db } from '../db/db.ts';
import { documents, institutes, modelCalls, runs, runSteps, users } from '../db/schema.ts';
import { AppError } from '../errors.ts';
import { SarvamError, type CallRecord } from '../sarvam/client.ts';
import { MONTH, PriceService } from './prices.ts';

export interface RunContext {
  runId: string;
  step<T>(name: string, work: () => Promise<T>, detail?: (result: T) => string): Promise<T>;
  onCall(record: CallRecord): Promise<void>;
}
/** One spoken turn can take eight calls: hearing it, up to five steps, a search and the voice. */
const PER_MINUTE = 60;
const PER_DAY = 800;
/** A sample learner is free to open, so each one gets less of the shared budget. */
const SAMPLE_DAY_INR = 25;

/** Requests that are safe to show. Everything else about a check could give away its answers, so anything not named here stays hidden. */
const OPEN = new Set(['step', 'intent', 'rewritten', 'syllabus', 'outline', 'lesson', 'chart', 'answer', 'picture']);
const KEEP = 800;
const cut = (s: string | undefined) => (s && s.length > KEEP ? `${s.slice(0, KEEP)}…` : s);

/** Which run and step the current code belongs to. It follows async calls, so nothing has to pass it along. */
const here = new AsyncLocalStorage<{ ctx: RunContext; stepId: string | null; fault: { kind: Fault | null } }>();

/** Records what really happened, step by step. */
@Injectable()
export class RunService {
  private readonly armed = new Map<string, Fault>();
  constructor(
    @Inject(DB) private readonly db: Db,
    @Inject(PriceService) private readonly prices: PriceService,
  ) {}

  /**
   * Protects shared credits. The total limit matters most: clearing cookies gives a visitor a new session and new personal limits.
   * `pages` is what this request is about to send. Pages already waiting are counted too.
   */
  async guard(userId: string, pages = 0) {
    const spent = sql<number>`coalesce(sum(${modelCalls.costInr}), 0)::float8`;
    const [[total], [mine], [waiting], [who]] = await Promise.all([
      this.db.select({ inr: spent }).from(modelCalls),
      this.db.select({ inr: spent }).from(modelCalls).where(and(eq(modelCalls.userId, userId), gt(modelCalls.createdAt, new Date(Date.now() - 864e5)))),
      this.db.select({ all: sql<number>`coalesce(sum(${documents.pageCount}), 0)::int`, mine: sql<number>`coalesce(sum(${documents.pageCount}) filter (where ${documents.userId} = ${userId}), 0)::int` }).from(documents).where(inArray(documents.status, ['queued', 'reading'])),
      this.db.select({ email: users.email, instituteId: users.instituteId, limit: institutes.aiLimit }).from(users).leftJoin(institutes, eq(institutes.id, users.instituteId)).where(eq(users.id, userId)),
    ]);
    const { limits, page } = this.prices;
    const most = who?.email ? limits.perPerson : Math.min(SAMPLE_DAY_INR, limits.perPerson);
    if (total!.inr + (waiting!.all + pages) * page >= limits.total) throw new AppError(503, 'BUDGET_EXCEEDED', "DoneLoop has used its AI budget, so AI features are paused. Your plan and documents are safe.");
    if (mine!.inr + (waiting!.mine + pages) * page >= most) throw new AppError(429, 'BUDGET_EXCEEDED', `That would pass today's AI limit. ${pages ? 'Try a shorter document, or come back' : 'Come back'} tomorrow${who?.email ? '' : ', or create an account for a higher limit'}.`);
    if (who?.instituteId && who.limit !== null) {
      const together = eq(users.instituteId, who.instituteId);
      const [[used], [queued]] = await Promise.all([
        this.db.select({ inr: spent }).from(modelCalls).innerJoin(users, eq(users.id, modelCalls.userId)).where(and(together, sql`${modelCalls.createdAt} >= ${MONTH}`)),
        this.db.select({ n: sql<number>`coalesce(sum(${documents.pageCount}), 0)::int` }).from(documents).innerJoin(users, eq(users.id, documents.userId)).where(and(together, inArray(documents.status, ['queued', 'reading']))),
      ]);
      if (used!.inr + (queued!.n + pages) * page >= who.limit) throw new AppError(429, 'BUDGET_EXCEEDED', "Your institute has reached this month's AI limit. Your plan and documents are safe. Ask your institute, or come back next month.");
    }
    const since = async (ms: number) => {
      const [r] = await this.db.select({ n: count() }).from(modelCalls).where(and(eq(modelCalls.userId, userId), gt(modelCalls.createdAt, new Date(Date.now() - ms))));
      return r?.n ?? 0;
    };
    if ((await since(60_000)) >= PER_MINUTE) throw new AppError(429, 'RATE_LIMITED', 'That was a lot of AI requests at once. Wait a minute and try again.', true);
    if ((await since(864e5)) >= PER_DAY) throw new AppError(429, 'BUDGET_EXCEEDED', "You've reached today's AI limit. It resets over the next 24 hours.");
  }

  /** Work inside a run joins it, so one request is always one run. */
  async run<T>(userId: string, kind: string, work: (ctx: RunContext) => Promise<T>, about?: string): Promise<T> {
    const outer = here.getStore();
    if (outer) return work(outer.ctx);
    const fault = this.armed.get(userId) ?? null;
    this.armed.delete(userId);
    const [row] = await this.db.insert(runs).values({ userId, kind, about: about?.slice(0, 300), fault, status: 'running', startedAt: new Date() }).returning({ id: runs.id });
    const runId = row!.id;
    let seq = 0;
    const ctx: RunContext = {
      runId,
      onCall: async (r) => {
        await this.db.insert(modelCalls).values({ userId, runId, stepId: here.getStore()?.stepId, ...r, ...(OPEN.has(r.name ?? '') ? { input: cut(r.input), output: cut(r.output) } : { input: null, output: null }) });
      },
      step: async (name, fn, detail) => {
        const at = here.getStore()!;
        const [s] = await this.db.insert(runSteps).values({ runId, parentId: at.stepId, seq: ++seq, name, status: 'running', startedAt: new Date() }).returning({ id: runSteps.id });
        const finish = (v: Partial<typeof runSteps.$inferInsert>) => this.db.update(runSteps).set({ finishedAt: new Date(), ...v }).where(eq(runSteps.id, s!.id));
        try {
          const result = await here.run({ ...at, stepId: s!.id }, fn);
          await finish({ status: 'succeeded', detail: detail?.(result) });
          return result;
        } catch (e) {
          await finish({ status: 'failed', errorClass: e instanceof SarvamError ? e.errorClass : e instanceof AppError ? 'permanent' : 'internal' });
          throw e;
        }
      },
    };
    try {
      const result = await here.run({ ctx, stepId: null, fault: { kind: fault } }, () => work(ctx));
      await this.db.update(runs).set({ status: 'succeeded', finishedAt: new Date() }).where(eq(runs.id, runId));
      return result;
    } catch (e) {
      const known = e instanceof SarvamError || e instanceof AppError;
      await this.db.update(runs).set({ status: 'failed', error: known ? e.message : 'Internal error', finishedAt: new Date() }).where(eq(runs.id, runId));
      throw e;
    }
  }

  /** The learner's next run meets this failure once. Only their own run, and only one. */
  break(userId: string, fault: Fault) {
    this.armed.set(userId, fault);
  }
  disarm(userId: string) {
    this.armed.delete(userId);
  }

  /** Stands in for one reply from Sarvam when the current run has a planned failure. The recovery that follows is the ordinary code. */
  /** Whether this fault still waits to happen in the current run. */
  breaking(kind: Fault): boolean {
    return here.getStore()?.fault?.kind === kind;
  }
  sabotage(url: string): Response | null {
    const f = here.getStore()?.fault;
    if (!f?.kind) return null;
    const chat = url.endsWith('/v2/chat/completions');
    if (f.kind === 'search' ? !url.endsWith('/v2/embeddings') : !chat) return null;
    const kind = f.kind;
    f.kind = null;
    if (kind === 'outage') return Response.json({ error: { message: 'Added on purpose', code: 'internal_server_error' } }, { status: 503 });
    if (kind === 'search') return Response.json({ error: { message: 'Added on purpose', code: 'invalid_request_error' } }, { status: 400 });
    return Response.json({ choices: [{ finish_reason: 'stop', message: { content: '{"tool": "banana", ' } }] });
  }

  private async load(userId: string, where?: SQL, limit = 40) {
    const list = await this.db.select().from(runs).where(and(eq(runs.userId, userId), where)).orderBy(desc(runs.startedAt)).limit(limit);
    const ids = list.map((r) => r.id);
    if (!ids.length) return [];
    const [steps, calls] = await Promise.all([
      this.db.select().from(runSteps).where(inArray(runSteps.runId, ids)).orderBy(asc(runSteps.seq)),
      this.db.select().from(modelCalls).where(and(eq(modelCalls.userId, userId), inArray(modelCalls.runId, ids))).orderBy(asc(modelCalls.createdAt)),
    ]);
    return list.map((r) => this.shape(r, steps.filter((s) => s.runId === r.id), calls.filter((c) => c.runId === r.id)));
  }
  private shape(r: typeof runs.$inferSelect, steps: (typeof runSteps.$inferSelect)[], calls: (typeof modelCalls.$inferSelect)[]): RunDetail {
    const since = (d: Date) => Math.max(0, d.getTime() - r.startedAt.getTime());
    return {
      id: r.id, kind: r.kind, about: r.about, status: r.status, error: r.error, fault: r.fault, startedAt: r.startedAt.toISOString(), ms: r.finishedAt && since(r.finishedAt),
      calls: calls.length, problems: calls.filter((c) => c.status !== 'ok').length + steps.filter((s) => s.status === 'failed' && !calls.some((c) => c.stepId === s.id && c.status !== 'ok') && !steps.some((k) => k.parentId === s.id && k.status === 'failed')).length, costInr: calls.reduce((n, c) => n + c.costInr, 0),
      steps: steps.map((s) => ({
        id: s.id, parentId: s.parentId, name: s.name, status: s.status, detail: s.detail, errorClass: s.errorClass, from: since(s.startedAt), to: s.finishedAt && since(s.finishedAt),
        calls: calls.filter((c) => c.stepId === s.id).map((c) => ({ capability: c.capability, model: c.model, ok: c.status === 'ok', errorClass: c.errorClass, ms: c.latencyMs, tokens: (c.inputTokens ?? 0) + (c.outputTokens ?? 0), costInr: c.costInr, prompt: c.prompt, input: c.input, output: c.output, hidden: (c.name !== null || c.capability === 'decide') && !OPEN.has(c.name ?? '') })),
      })),
    };
  }
  async list(userId: string): Promise<RunInfo[]> {
    return (await this.load(userId)).map(({ steps: _, ...r }) => r);
  }
  async one(userId: string, id: string): Promise<RunDetail> {
    const [r] = await this.load(userId, eq(runs.id, id), 1);
    if (!r) throw new AppError(404, 'NOT_FOUND', 'That run no longer exists.');
    return r;
  }
  /** Finished work only, so a run that broke off does not make its kind look cheap. */
  async costs(userId: string): Promise<RunCosts['items']> {
    const per = this.db.select({ id: runs.id, kind: runs.kind, inr: sql<number>`sum(${modelCalls.costInr})`.as('inr') }).from(runs).innerJoin(modelCalls, eq(modelCalls.runId, runs.id)).where(and(eq(runs.userId, userId), eq(runs.status, 'succeeded'))).groupBy(runs.id, runs.kind).as('per');
    return this.db.select({ kind: per.kind, runs: sql<number>`count(*)::int`, averageInr: sql<number>`avg(${per.inr})::float8` }).from(per).groupBy(per.kind).orderBy(sql`avg(${per.inr}) desc`);
  }
  /** What is happening right now, if anything. */
  async live(userId: string): Promise<RunDetail | null> {
    return (await this.load(userId, eq(runs.status, 'running'), 1))[0] ?? null;
  }

  /** Work that was running when the server stopped did not finish, so say so. */
  async closeInterrupted() {
    await this.db.update(runs).set({ status: 'failed', error: 'The server restarted during this run', finishedAt: new Date() }).where(eq(runs.status, 'running'));
    await this.db.update(runSteps).set({ status: 'failed', errorClass: 'interrupted', finishedAt: new Date() }).where(eq(runSteps.status, 'running'));
  }
}
