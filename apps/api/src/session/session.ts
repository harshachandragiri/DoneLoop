import { createHash, randomBytes } from 'node:crypto';
import { Body, Controller, Get, Inject, Injectable, Patch, Req, Res } from '@nestjs/common';
import { UpdateMe, type Me } from '@doneloop/shared';
import { and, eq, gt } from 'drizzle-orm';
import type { Request, Response } from 'express';
import { DB, type Db } from '../db/db.ts';
import { authSessions, users } from '../db/schema.ts';
import { AppError, parse } from '../errors.ts';

export const COOKIE = 'dl_session';
const DAYS = 30;
const hash = (token: string) => createHash('sha256').update(token).digest('hex');

/** Keeps the learner's own session while they look around the sample. */
export const HOME = 'dl_home';
function readCookie(req: Request, name = COOKIE): string | undefined {
  for (const part of (req.headers.cookie ?? '').split(';')) {
    const [k, v] = part.trim().split('=');
    if (k === name && v) return v;
  }
  return undefined;
}

type User = typeof users.$inferSelect;
export const toMe = (u: User): Me => ({ id: u.id, displayName: u.displayName, createdAt: u.createdAt.toISOString(), sample: u.sample, email: u.email });

/** High enough for a classroom behind one address. */
const GUESTS_PER_HOUR = 100;

/** Guest sessions: each browser gets its own private account. Only the token's hash is stored. */
@Injectable()
export class SessionService {
  constructor(@Inject(DB) private readonly db: Db) {}

  async find(req: Request): Promise<User | null> {
    return this.owner(readCookie(req));
  }

  private async owner(token: string | undefined): Promise<User | null> {
    if (!token) return null;
    const [row] = await this.db
      .select({ user: users })
      .from(authSessions)
      .innerJoin(users, eq(users.id, authSessions.userId))
      .where(and(eq(authSessions.tokenHash, hash(token)), gt(authSessions.expiresAt, new Date())));
    return row?.user ?? null;
  }

  async require(req: Request): Promise<User> {
    const user = await this.find(req);
    if (!user) throw new AppError(401, 'UNAUTHENTICATED', 'Your session has ended. Reload the page to continue.');
    return user;
  }

  private set(res: Response, name: string, token: string, expires = new Date(Date.now() + DAYS * 864e5)) {
    res.cookie(name, token, { httpOnly: true, sameSite: 'lax', secure: process.env.NODE_ENV === 'production', expires, path: '/' });
  }

  /** A new token at every sign-in, so an old one cannot be reused. */
  async signIn(req: Request, res: Response, userId: string) {
    await this.end(req);
    const token = randomBytes(32).toString('base64url');
    const expiresAt = new Date(Date.now() + DAYS * 864e5);
    await this.db.insert(authSessions).values({ userId, tokenHash: hash(token), expiresAt });
    this.set(res, COOKIE, token, expiresAt);
    res.clearCookie(HOME, { path: '/' });
  }
  private async end(req: Request) {
    const token = readCookie(req);
    if (token) await this.db.delete(authSessions).where(eq(authSessions.tokenHash, hash(token)));
  }
  async signOut(req: Request, res: Response) {
    await this.end(req);
    res.clearCookie(COOKIE, { path: '/' });
    res.clearCookie(HOME, { path: '/' });
  }

  /** Signs this browser in as the sample learner and keeps the way back. */
  async visit(req: Request, res: Response, userId: string) {
    const mine = readCookie(req);
    const token = randomBytes(32).toString('base64url');
    await this.db.insert(authSessions).values({ userId, tokenHash: hash(token), expiresAt: new Date(Date.now() + 864e5) });
    if (mine) this.set(res, HOME, mine);
    this.set(res, COOKIE, token);
  }

  /** The learner to go back to, or null if that session is gone. */
  async home(req: Request, res: Response): Promise<User | null> {
    const token = readCookie(req, HOME);
    const user = await this.owner(token);
    res.clearCookie(HOME, { path: '/' });
    if (user) this.set(res, COOKIE, token!);
    else res.clearCookie(COOKIE, { path: '/' });
    return user;
  }

  /** New guests by address. A guest costs a database row and gets a fresh AI limit, so they cannot be made without end. */
  private readonly guests = new Map<string, { n: number; until: number }>();
  private welcome(ip: string) {
    const now = Date.now();
    if (this.guests.size > 5000) for (const [k, v] of this.guests) if (v.until < now) this.guests.delete(k);
    const old = this.guests.get(ip);
    const g = old && old.until > now ? old : { n: 0, until: now + 3_600_000 };
    this.guests.set(ip, g);
    if (++g.n > GUESTS_PER_HOUR) throw new AppError(429, 'RATE_LIMITED', 'Many people started from this network in the last hour. Sign in, or try again later.');
  }

  async start(req: Request, res: Response): Promise<User> {
    this.welcome(req.ip ?? '');
    const token = randomBytes(32).toString('base64url');
    const expiresAt = new Date(Date.now() + DAYS * 864e5);
    const user = await this.db.transaction(async (tx) => {
      const [u] = await tx.insert(users).values({ displayName: 'Learner' }).returning();
      if (!u) throw new Error('User was not created');
      await tx.insert(authSessions).values({ userId: u.id, tokenHash: hash(token), expiresAt });
      return u;
    });
    this.set(res, COOKIE, token, expiresAt);
    return user;
  }
}

@Controller('api/v1/me')
export class MeController {
  constructor(
    @Inject(SessionService) private readonly sessions: SessionService,
    @Inject(DB) private readonly db: Db,
  ) {}

  @Get()
  async me(@Req() req: Request, @Res({ passthrough: true }) res: Response): Promise<Me> {
    return toMe((await this.sessions.find(req)) ?? (await this.sessions.start(req, res)));
  }

  /** Unlike the plain read, this never creates a guest. */
  @Get('current')
  async current(@Req() req: Request) {
    const user = await this.sessions.find(req);
    return { me: user ? toMe(user) : null };
  }

  @Patch()
  async update(@Req() req: Request, @Body() body: unknown): Promise<Me> {
    const user = await this.sessions.require(req);
    const [u] = await this.db.update(users).set(parse(UpdateMe, body)).where(eq(users.id, user.id)).returning();
    return toMe(u ?? user);
  }
}
