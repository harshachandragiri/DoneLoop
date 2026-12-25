import { Inject, Injectable } from '@nestjs/common';
import { and, count, eq, gt, inArray, sql } from 'drizzle-orm';
import { CONFIG, type Config } from '../config.ts';
import { DB, type Db } from '../db/db.ts';
import { documents, modelCalls, runs, runSteps } from '../db/schema.ts';
import { AppError } from '../errors.ts';
import { PAGE_COST, SarvamError, type CallRecord } from '../sarvam/client.ts';

export interface RunContext {
  runId: string;
  step<T>(name: string, work: () => Promise<T>, detail?: (result: T) => string): Promise<T>;
  onCall(record: CallRecord): Promise<void>;
}
/** One spoken turn can take eight calls: hearing it, up to five steps, a search and the voice. */
const PER_MINUTE = 60;
const PER_DAY = 800;
const USER_DAY_INR = 50;

/** Records what really happened, step by step. */
@Injectable()
export class RunService {
  constructor(
    @Inject(DB) private readonly db: Db,
    @Inject(CONFIG) private readonly config: Config,
  ) {}

  /**
   * Protects shared credits. The total limit matters most: clearing cookies gives a visitor a new session and new personal limits.
   * `pages` is what this request is about to send. Pages already waiting are counted too.
   */
  async guard(userId: string, pages = 0) {
    const spent = sql<number>`coalesce(sum(${modelCalls.costInr}), 0)::float8`;
    const [[total], [mine], [waiting]] = await Promise.all([
      this.db.select({ inr: spent }).from(modelCalls),
      this.db.select({ inr: spent }).from(modelCalls).where(and(eq(modelCalls.userId, userId), gt(modelCalls.createdAt, new Date(Date.now() - 864e5)))),
      this.db.select({ all: sql<number>`coalesce(sum(${documents.pageCount}), 0)::int`, mine: sql<number>`coalesce(sum(${documents.pageCount}) filter (where ${documents.userId} = ${userId}), 0)::int` }).from(documents).where(inArray(documents.status, ['queued', 'reading'])),
    ]);
    if (total!.inr + (waiting!.all + pages) * PAGE_COST >= this.config.SARVAM_BUDGET_INR) throw new AppError(503, 'BUDGET_EXCEEDED', "DoneLoop has used its AI budget, so AI features are paused. Your plan and documents are safe.");
    if (mine!.inr + (waiting!.mine + pages) * PAGE_COST >= USER_DAY_INR) throw new AppError(429, 'BUDGET_EXCEEDED', "That would pass today's AI limit. Try a shorter document, or come back tomorrow.");
    const since = async (ms: number) => {
      const [r] = await this.db.select({ n: count() }).from(modelCalls).where(and(eq(modelCalls.userId, userId), gt(modelCalls.createdAt, new Date(Date.now() - ms))));
      return r?.n ?? 0;
    };
    if ((await since(60_000)) >= PER_MINUTE) throw new AppError(429, 'RATE_LIMITED', 'That was a lot of AI requests at once. Wait a minute and try again.', true);
    if ((await since(864e5)) >= PER_DAY) throw new AppError(429, 'BUDGET_EXCEEDED', "You've reached today's AI limit. It resets over the next 24 hours.");
  }

  async run<T>(userId: string, kind: string, work: (ctx: RunContext) => Promise<T>): Promise<T> {
    const [row] = await this.db.insert(runs).values({ userId, kind, status: 'running' }).returning({ id: runs.id });
    const runId = row!.id;
    let seq = 0;
    const ctx: RunContext = {
      runId,
      onCall: async (r) => {
        await this.db.insert(modelCalls).values({ userId, runId, ...r });
      },
      step: async (name, fn, detail) => {
        const [s] = await this.db.insert(runSteps).values({ runId, seq: ++seq, name, status: 'running' }).returning({ id: runSteps.id });
        const finish = (v: Partial<typeof runSteps.$inferInsert>) => this.db.update(runSteps).set({ finishedAt: new Date(), ...v }).where(eq(runSteps.id, s!.id));
        try {
          const result = await fn();
          await finish({ status: 'succeeded', detail: detail?.(result) });
          return result;
        } catch (e) {
          await finish({ status: 'failed', errorClass: e instanceof SarvamError ? e.errorClass : e instanceof AppError ? 'permanent' : 'internal' });
          throw e;
        }
      },
    };
    try {
      const result = await work(ctx);
      await this.db.update(runs).set({ status: 'succeeded', finishedAt: new Date() }).where(eq(runs.id, runId));
      return result;
    } catch (e) {
      const known = e instanceof SarvamError || e instanceof AppError;
      await this.db.update(runs).set({ status: 'failed', error: known ? e.message : 'Internal error', finishedAt: new Date() }).where(eq(runs.id, runId));
      throw e;
    }
  }

  /** Work that was running when the server stopped did not finish, so say so. */
  async closeInterrupted() {
    await this.db.update(runs).set({ status: 'failed', error: 'The server restarted during this run', finishedAt: new Date() }).where(eq(runs.status, 'running'));
    await this.db.update(runSteps).set({ status: 'failed', errorClass: 'interrupted', finishedAt: new Date() }).where(eq(runSteps.status, 'running'));
  }
}
