import { createHash, randomBytes, randomInt } from 'node:crypto';
import { Body, Controller, Get, HttpCode, Inject, Injectable, Post, Put, Req } from '@nestjs/common';
import { Confirm, SaveReminders, SendCode, type Channel, type Reminders } from '@doneloop/shared';
import { and, desc, eq, gt, sql } from 'drizzle-orm';
import type { Request } from 'express';
import { z } from 'zod';
import { CONFIG, type Config } from '../config.ts';
import { DB, type Db } from '../db/db.ts';
import { contacts, deliveries, reminders, users } from '../db/schema.ts';
import { AppError, parse } from '../errors.ts';
import { GoalService, isTimezone, todayIn } from '../goals/goals.ts';
import { FETCH } from '../sarvam/sarvam.ts';
import { SessionService } from '../session/session.ts';
import { ChannelError, email, whatsapp, type Sender } from './channels.ts';
import { compose } from './message.ts';

type User = typeof users.$inferSelect;
const CODE_MINUTES = 10;
const CODE_TRIES = 5;
const CODES_A_DAY = 5;
/** After this many minutes a reminder is stale, for example when the server was off. */
const LATE = 180;
const minutes = (t: string) => Number(t.slice(0, 2)) * 60 + Number(t.slice(3));
const clock = (timezone: string, now: Date) => new Intl.DateTimeFormat('en-GB', { timeZone: timezone, hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).format(now);

@Injectable()
export class ReminderService {
  private readonly senders: Record<Channel, Sender | null>;
  private timer?: NodeJS.Timeout;
  private scanning = false;

  constructor(
    @Inject(DB) private readonly db: Db,
    @Inject(CONFIG) private readonly config: Config,
    @Inject(FETCH) fetcher: typeof fetch,
    @Inject(GoalService) private readonly goals: GoalService,
  ) {
    this.senders = { email: email(config), whatsapp: whatsapp(config, fetcher) };
  }

  begin() {
    const tick = () => void this.scan().catch((e: unknown) => console.error(JSON.stringify({ level: 'error', msg: 'Reminder scan failed', name: (e as Error)?.name })));
    this.timer = setInterval(tick, 60_000);
    this.timer.unref();
  }
  stop() {
    clearInterval(this.timer);
  }

  async get(userId: string): Promise<Reminders> {
    const [[r], list, sent, goal] = await Promise.all([
      this.db.select().from(reminders).where(eq(reminders.userId, userId)),
      this.db.select().from(contacts).where(eq(contacts.userId, userId)),
      this.db.select({ day: deliveries.day, channel: deliveries.channel, status: deliveries.status, error: deliveries.error }).from(deliveries).where(eq(deliveries.userId, userId)).orderBy(desc(deliveries.day), deliveries.channel).limit(6),
      this.goals.current(userId),
    ]);
    const contact = (channel: Channel) => {
      const c = list.find((x) => x.channel === channel);
      return { address: c?.address ?? null, verified: c?.verified ?? false, on: c?.on ?? false, connected: Boolean(this.senders[channel]) };
    };
    const weekly = r?.weekly ?? true;
    return { time: r?.time ?? '19:00', weekly, email: contact('email'), whatsapp: contact('whatsapp'), preview: compose(goal, weekly)?.join('\n') ?? null, sent };
  }

  private own(user: User) {
    if (user.sample) throw new AppError(403, 'SAMPLE', 'This is the sample learner. Go back to your own work to set up reminders.');
  }

  async save(user: User, input: SaveReminders): Promise<Reminders> {
    this.own(user);
    if (!isTimezone(input.timezone)) throw new AppError(400, 'VALIDATION_FAILED', 'timezone: unknown time zone');
    const { time, timezone, weekly } = input;
    await this.db.transaction(async (tx) => {
      await tx.insert(reminders).values({ userId: user.id, time, timezone, weekly, stopToken: randomBytes(24).toString('base64url') }).onConflictDoUpdate({ target: reminders.userId, set: { time, timezone, weekly } });
      for (const channel of ['email', 'whatsapp'] as const) await tx.update(contacts).set({ on: input[channel] }).where(and(eq(contacts.userId, user.id), eq(contacts.channel, channel), eq(contacts.verified, true)));
    });
    return this.get(user.id);
  }

  /** Proves the address belongs to the learner, so nobody can point reminders at a stranger. */
  async sendCode(user: User, { channel, address }: z.output<typeof SendCode>): Promise<Reminders> {
    this.own(user);
    const send = this.senders[channel];
    if (!send) throw new AppError(409, 'NOT_CONNECTED', `${channel === 'email' ? 'Email' : 'WhatsApp'} is not connected on this server yet.`);
    const to = channel === 'email' ? address.toLowerCase() : address;
    const day = new Date(Date.now() - 864e5);
    // Counted per address across all visitors, because a new account is free.
    const recent = await this.db.select({ userId: contacts.userId, at: contacts.codeSentAt, n: contacts.codesSent }).from(contacts).where(and(eq(contacts.channel, channel), gt(contacts.codeSentAt, day), sql`(${contacts.address} = ${to} or ${contacts.userId} = ${user.id})`));
    if (recent.some((c) => Date.now() - c.at!.getTime() < 60_000)) throw new AppError(429, 'RATE_LIMITED', 'Wait a minute before asking for another code.', true);
    if (recent.reduce((n, c) => n + c.n, 0) >= CODES_A_DAY) throw new AppError(429, 'RATE_LIMITED', 'Too many codes today. Try again tomorrow.');
    const code = String(randomInt(1e6)).padStart(6, '0');
    const mine = recent.find((c) => c.userId === user.id)?.n ?? 0;
    const row = { address: to, verified: false, on: false, codeHash: this.hash(user.id, code), codeSentAt: new Date(), codeTries: 0, codesSent: mine + 1 };
    await this.db.insert(contacts).values({ userId: user.id, channel, ...row }).onConflictDoUpdate({ target: [contacts.userId, contacts.channel], set: row });
    try {
      await send(to, { subject: 'Your DoneLoop code', lines: [`Your DoneLoop code is ${code}. It works for ${CODE_MINUTES} minutes.`, 'If you did not ask for this, ignore it. Nothing else will be sent.'], link: this.config.WEB_ORIGIN });
    } catch (e) {
      if (e instanceof ChannelError) throw new AppError(502, 'SEND_FAILED', e.message, true);
      throw e;
    }
    return this.get(user.id);
  }

  async confirm(user: User, { channel, code }: Confirm): Promise<Reminders> {
    this.own(user);
    const where = and(eq(contacts.userId, user.id), eq(contacts.channel, channel));
    // The try is counted before the code is compared, so parallel guesses cannot get extra tries.
    const [c] = await this.db.update(contacts).set({ codeTries: sql`${contacts.codeTries} + 1` }).where(where).returning();
    if (!c?.codeHash || c.codeTries > CODE_TRIES || Date.now() - c.codeSentAt!.getTime() > CODE_MINUTES * 60_000) throw new AppError(400, 'CODE_EXPIRED', 'That code no longer works. Ask for a new one.');
    if (c.codeHash !== this.hash(user.id, code)) throw new AppError(400, 'CODE_WRONG', 'That code is not right. Check it and try again.');
    await this.db.update(contacts).set({ verified: true, on: true, codeHash: null }).where(where);
    return this.get(user.id);
  }
  private hash(userId: string, code: string) {
    return createHash('sha256').update(`${userId}:${code}`).digest('hex');
  }

  /** From the link inside a message. Turns every channel off. */
  async stopAll(token: string) {
    const [r] = await this.db.select({ userId: reminders.userId }).from(reminders).where(eq(reminders.stopToken, token));
    if (!r) throw new AppError(404, 'NOT_FOUND', 'That link no longer works. You can turn reminders off in Settings.');
    await this.db.update(contacts).set({ on: false }).where(eq(contacts.userId, r.userId));
  }

  /** Finds due reminders by query each minute, so a changed plan never leaves a stale job behind. */
  async scan(now = new Date()): Promise<number> {
    if (this.scanning) return 0;
    this.scanning = true;
    let sent = 0;
    try {
      const rows = await this.db
        .select({ r: reminders, channel: contacts.channel, address: contacts.address })
        .from(reminders)
        .innerJoin(contacts, eq(contacts.userId, reminders.userId))
        .innerJoin(users, eq(users.id, reminders.userId))
        .where(and(eq(contacts.on, true), eq(contacts.verified, true), eq(users.sample, false)));
      for (const { r, channel, address } of rows) {
        const send = this.senders[channel];
        const past = minutes(clock(r.timezone, now)) - minutes(r.time);
        if (!send || past < 0 || past >= LATE) continue;
        // One learner's plan that cannot be read must not stop everyone after them.
        const lines = await this.goals.current(r.userId).then((g) => compose(g, r.weekly)).catch((e: unknown) => {
          console.error(JSON.stringify({ level: 'error', msg: 'Reminder not written', name: (e as Error)?.name }));
          return null;
        });
        if (!lines) continue;
        const [claimed] = await this.db.insert(deliveries).values({ userId: r.userId, channel, day: todayIn(r.timezone, now) }).onConflictDoNothing().returning({ id: deliveries.id });
        if (!claimed) continue;
        const done = (v: Partial<typeof deliveries.$inferInsert>) => this.db.update(deliveries).set(v).where(eq(deliveries.id, claimed.id));
        try {
          await send(address, { subject: 'Your study plan for today', lines, link: this.config.WEB_ORIGIN, stop: `${this.config.WEB_ORIGIN}/stop?t=${r.stopToken}` });
          await done({ status: 'sent' });
          sent++;
        } catch (e) {
          await done({ status: 'failed', error: e instanceof ChannelError ? e.message : 'Something went wrong on our side.' });
        }
      }
    } finally {
      this.scanning = false;
    }
    return sent;
  }
}

@Controller('api/v1/reminders')
export class ReminderController {
  constructor(
    @Inject(ReminderService) private readonly reminders: ReminderService,
    @Inject(SessionService) private readonly sessions: SessionService,
  ) {}
  @Get()
  async get(@Req() req: Request) {
    return this.reminders.get((await this.sessions.require(req)).id);
  }
  @Put()
  async save(@Req() req: Request, @Body() body: unknown) {
    return this.reminders.save(await this.sessions.require(req), parse(SaveReminders, body));
  }
  @Post('code')
  @HttpCode(200)
  async code(@Req() req: Request, @Body() body: unknown) {
    return this.reminders.sendCode(await this.sessions.require(req), parse(SendCode as z.ZodType<z.output<typeof SendCode>>, body));
  }
  @Post('confirm')
  @HttpCode(200)
  async confirm(@Req() req: Request, @Body() body: unknown) {
    return this.reminders.confirm(await this.sessions.require(req), parse(Confirm, body));
  }
  @Post('stop')
  @HttpCode(200)
  async stop(@Body() body: unknown) {
    await this.reminders.stopAll(parse(z.strictObject({ token: z.string().min(10).max(100) }), body).token);
    return {};
  }
}
