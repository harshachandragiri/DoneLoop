import { Body, Controller, Delete, Get, HttpCode, Inject, Injectable, Param, ParseUUIDPipe, Post, Req } from '@nestjs/common';
import { ChatNote, StartChat, type AssistantReply, type ChatInfo, type ChatLog } from '@doneloop/shared';
import { and, asc, count, desc, eq, ne, sql } from 'drizzle-orm';
import type { Request } from 'express';
import { DB, type Db } from '../db/db.ts';
import { chatMessages, chats } from '../db/schema.ts';
import { AppError, parse } from '../errors.ts';
import { GoalService } from '../goals/goals.ts';
import { ANYONE, SessionService } from '../session/session.ts';

const MOST = 60;
/** Enough to read back. Older messages stay stored. */
const SHOWN = 120;
type Row = typeof chats.$inferSelect;
const info = (c: Row): ChatInfo => ({ id: c.id, topicId: c.topicId, title: c.title, updatedAt: c.updatedAt.toISOString() });
const short = (s: string, n: number) => (s.length > n ? `${s.slice(0, n - 1).trimEnd()}…` : s);
const clean = (s: string) => s.replace(/[<>\s]+/g, ' ').trim();

/** Words that carry meaning. Small words would make every question look the same. */
const words = (s: string) => new Set((s.toLowerCase().match(/[\p{L}\p{M}\p{N}]+/gu) ?? []).filter((w) => w.length > 3 || /\d/.test(w)));
/** Whether a message repeats most of a question from a quiz that is still open. */
export function repeats(message: string, question: string): boolean {
  const [said, asked] = [words(message), words(question)];
  const both = [...asked].filter((w) => said.has(w)).length;
  return both >= 4 && both / asked.size >= 0.6;
}

/** Conversations that are kept. There is one for each topic, and general ones. Nobody can open another learner's. */
@Injectable()
export class ChatService {
  constructor(
    @Inject(DB) private readonly db: Db,
    @Inject(GoalService) private readonly goals: GoalService,
  ) {}
  private mine = (userId: string, id: string) => and(eq(chats.userId, userId), eq(chats.id, id));

  /** Chats that have something in them, newest first. */
  async list(userId: string): Promise<ChatInfo[]> {
    const rows = await this.db.select().from(chats).where(and(eq(chats.userId, userId), sql`exists (select 1 from ${chatMessages} where ${chatMessages.chatId} = ${chats.id})`)).orderBy(desc(chats.updatedAt));
    return rows.map(info);
  }

  async start(userId: string, topicId: string | null): Promise<ChatInfo> {
    if (topicId) {
      const topic = (await this.goals.current(userId))?.topics.find((t) => t.id === topicId);
      if (!topic) throw new AppError(404, 'NOT_FOUND', 'That topic is not in your plan.');
      const find = async () => (await this.db.select().from(chats).where(and(eq(chats.userId, userId), eq(chats.topicId, topicId))))[0];
      // Room is made only for a new chat, so opening one can never delete another.
      const had = await find();
      if (had) return info(had);
      await this.room(userId);
      await this.db.insert(chats).values({ userId, topicId, title: topic.title }).onConflictDoNothing();
      return info((await find())!);
    }
    // An empty chat is used again, so opening the page many times leaves nothing behind.
    const [empty] = await this.db.select().from(chats).where(and(eq(chats.userId, userId), sql`${chats.topicId} is null and not exists (select 1 from ${chatMessages} where ${chatMessages.chatId} = ${chats.id})`)).limit(1);
    if (empty) return info(empty);
    await this.room(userId);
    const [row] = await this.db.insert(chats).values({ userId, title: 'New chat' }).returning();
    return info(row!);
  }
  /** Beyond the limit, the chat that was quiet for longest makes room. */
  private async room(userId: string) {
    const [n] = await this.db.select({ n: count() }).from(chats).where(eq(chats.userId, userId));
    if (n!.n < MOST) return;
    const [old] = await this.db.select({ id: chats.id }).from(chats).where(eq(chats.userId, userId)).orderBy(asc(chats.updatedAt)).limit(1);
    if (old) await this.db.delete(chats).where(this.mine(userId, old.id));
  }

  async one(userId: string, id: string): Promise<Row> {
    const [row] = await this.db.select().from(chats).where(this.mine(userId, id));
    if (!row) throw new AppError(404, 'NOT_FOUND', 'That chat no longer exists.');
    return row;
  }
  async open(userId: string, id: string): Promise<ChatLog> {
    const chat = await this.one(userId, id);
    const rows = await this.db.select().from(chatMessages).where(and(eq(chatMessages.userId, userId), eq(chatMessages.chatId, id))).orderBy(desc(chatMessages.seq)).limit(SHOWN);
    return { ...info(chat), messages: rows.reverse().map((m) => ({ from: m.from, text: m.text, basis: m.basis ?? null, files: m.files ?? [], at: m.createdAt.toISOString() })) };
  }
  async remove(userId: string, id: string) {
    const gone = await this.db.delete(chats).where(this.mine(userId, id)).returning({ id: chats.id });
    if (!gone.length) throw new AppError(404, 'NOT_FOUND', 'That chat no longer exists.');
  }

  async add(userId: string, id: string, list: { from: 'you' | 'assistant'; text: string; basis?: ChatLog['messages'][number]['basis']; files?: string[] }[]) {
    const chat = await this.one(userId, id);
    await this.db.insert(chatMessages).values(list.map((m) => ({ userId, chatId: id, from: m.from, text: m.text, basis: m.basis ?? null, files: m.files?.length ? m.files : null })));
    const first = list.find((m) => m.from === 'you')?.text;
    await this.db.update(chats).set({ updatedAt: new Date(), ...(chat.title === 'New chat' && first && { title: short(clean(first), 60) }) }).where(this.mine(userId, id));
  }
  /** One turn: what was asked, and the reply with what it rests on. The preview itself is not kept, because it may no longer fit the plan. */
  async turn(userId: string, id: string, message: string, r: AssistantReply, files: string[] = []) {
    const text = r.proposal ? `${r.reply} [Preview: ${r.proposal.title}]` : r.reply;
    await this.add(userId, id, [{ from: 'you', text: message, files }, { from: 'assistant', text: text.trim() || 'Done.', basis: { links: r.links, sources: r.sources, answer: r.answer, tables: r.tables, chart: r.chart, ask: r.ask, steps: r.steps, runId: r.runId } }]);
  }

  /** What the last two other chats were about, in a few lines and without another model call. */
  async earlier(userId: string, except: string | null): Promise<string> {
    const others = await this.db.select().from(chats).where(and(eq(chats.userId, userId), except ? ne(chats.id, except) : undefined, sql`exists (select 1 from ${chatMessages} where ${chatMessages.chatId} = ${chats.id})`)).orderBy(desc(chats.updatedAt)).limit(2);
    const lines = await Promise.all(others.map(async (c) => {
      const last = (await this.db.select().from(chatMessages).where(and(eq(chatMessages.userId, userId), eq(chatMessages.chatId, c.id))).orderBy(desc(chatMessages.seq)).limit(8)).reverse();
      const asked = last.filter((m) => m.from === 'you').slice(-3).map((m) => `"${short(clean(m.text), 120)}"`);
      const reply = last.findLast((m) => m.from === 'assistant');
      return `- ${c.updatedAt.toISOString().slice(0, 10)}, ${c.topicId ? 'topic chat' : 'chat'} "${clean(c.title)}": they asked ${asked.join(', ') || 'nothing'}.${reply ? ` Last reply: "${short(clean(reply.text), 220)}"` : ''}`;
    }));
    return lines.join('\n');
  }
}

@Controller('api/v1/chats')
export class ChatController {
  constructor(
    @Inject(ChatService) private readonly chats: ChatService,
    @Inject(SessionService) private readonly sessions: SessionService,
  ) {}
  private uid = async (req: Request) => (await this.sessions.require(req, ANYONE)).id;
  @Get()
  async list(@Req() req: Request) {
    return { items: await this.chats.list(await this.uid(req)) };
  }
  @Post()
  @HttpCode(200)
  async start(@Req() req: Request, @Body() body: unknown) {
    return this.chats.start(await this.uid(req), parse(StartChat, body).topicId);
  }
  @Get(':id')
  async open(@Req() req: Request, @Param('id', ParseUUIDPipe) id: string) {
    return this.chats.open(await this.uid(req), id);
  }
  /** Lines the page says by itself, such as "Left as it was", so the kept chat reads the same. */
  @Post(':id/notes')
  @HttpCode(200)
  async note(@Req() req: Request, @Param('id', ParseUUIDPipe) id: string, @Body() body: unknown) {
    await this.chats.add(await this.uid(req), id, parse(ChatNote, body).lines);
    return {};
  }
  @Delete(':id')
  async remove(@Req() req: Request, @Param('id', ParseUUIDPipe) id: string) {
    await this.chats.remove(await this.uid(req), id);
    return {};
  }
}
