import { Inject, Injectable } from '@nestjs/common';
import { MemorySaver } from '@langchain/langgraph';
import { and, desc, eq, lt, notInArray, or } from 'drizzle-orm';
import { DB, type Db } from '../db/db.ts';
import { assistantWaits } from '../db/schema.ts';

type Packed = typeof assistantWaits.$inferInsert['state'];
const pack = (o: Record<string, unknown[]>) => Object.fromEntries(Object.entries(o).map(([k, l]) => [k, l.map((v) => (v instanceof Uint8Array ? { bytes: Buffer.from(v).toString('base64') } : v ?? null))]));
const unpack = (o: Record<string, unknown[]>) => Object.fromEntries(Object.entries(o).map(([k, l]) => [k, l.map((v) => (v && typeof v === 'object' && 'bytes' in v ? new Uint8Array(Buffer.from(String(v.bytes), 'base64')) : v ?? undefined))]));

const OPEN = 5;

/**
 * Keeps a question the assistant stopped at, until the person answers it. LangGraph makes the checkpoint in memory while it
 * works. Only a turn that has to wait is saved, as one row, so an ordinary answer costs no writes and a wait survives a restart.
 */
@Injectable()
export class WaitService {
  constructor(@Inject(DB) private readonly db: Db) {}

  async keep(userId: string, id: string, saver: MemorySaver, choices: string[]) {
    const all = saver.storage[id]?.[''] ?? {};
    const last = Object.keys(all).sort().at(-1)!;
    const state: Packed = { choices, checkpoint: pack({ [last]: all[last] as unknown[] }), writes: Object.fromEntries(Object.entries(saver.writes).filter(([k]) => (JSON.parse(k) as string[])[2] === last).map(([k, w]) => [k, pack(w as unknown as Record<string, unknown[]>)])) };
    await this.db.insert(assistantWaits).values({ id, userId, state });
    // A few for each person, because another tab or chat can be waiting too. After a day one can no longer be answered.
    const recent = this.db.select({ id: assistantWaits.id }).from(assistantWaits).where(eq(assistantWaits.userId, userId)).orderBy(desc(assistantWaits.createdAt)).limit(OPEN);
    await this.db.delete(assistantWaits).where(or(and(eq(assistantWaits.userId, userId), notInArray(assistantWaits.id, recent)), lt(assistantWaits.createdAt, new Date(Date.now() - 864e5))));
  }
  /** Takes the question away, so an answer sent twice goes on once. Null when it is not theirs, or was answered already. */
  async take(userId: string, id: string): Promise<{ saver: MemorySaver; choices: string[]; back: () => Promise<unknown> } | null> {
    const [row] = await this.db.delete(assistantWaits).where(and(eq(assistantWaits.id, id), eq(assistantWaits.userId, userId))).returning();
    if (!row || row.createdAt.getTime() < Date.now() - 864e5) return null;
    const saver = new MemorySaver();
    saver.storage[id] = { '': unpack(row.state.checkpoint) as never };
    for (const [k, w] of Object.entries(row.state.writes)) saver.writes[k] = unpack(w) as never;
    return { saver, choices: row.state.choices, back: () => this.db.insert(assistantWaits).values(row).onConflictDoNothing() };
  }
}
