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
const VISITS_PER_HOUR = 100;

/** Who may do what: an account can do everything, and a made-up sample learner can be opened to look around. Only the token's hash is stored. */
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
    // Work made before accounts were needed has no email. It waits until its owner creates an account in the same browser.
    if (!user || (!user.email && !user.sample)) throw new AppError(401, 'UNAUTHENTICATED', 'Sign in to continue.');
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
  async visit(req: Request, res: Response, make: () => Promise<string>) {
    this.welcome(req.ip ?? '');
    const userId = await make();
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

  /** Sample visits by address. They need no account, and each one is a new learner with its own AI limit, so they cannot be opened without end. */
  private readonly visitors = new Map<string, { n: number; until: number }>();
  private welcome(ip: string) {
    const now = Date.now();
    if (this.visitors.size > 5000) for (const [k, v] of this.visitors) if (v.until < now) this.visitors.delete(k);
    const old = this.visitors.get(ip);
    const g = old && old.until > now ? old : { n: 0, until: now + 3_600_000 };
    this.visitors.set(ip, g);
    if (++g.n > VISITS_PER_HOUR) throw new AppError(429, 'RATE_LIMITED', 'Many sample learners were opened from this network in the last hour. Try again later, or create an account.');
  }
}

@Controller('api/v1/me')
export class MeController {
  constructor(
    @Inject(SessionService) private readonly sessions: SessionService,
    @Inject(DB) private readonly db: Db,
  ) {}

  @Get()
  async me(@Req() req: Request): Promise<Me> {
    return toMe(await this.sessions.require(req));
  }

  /** Unlike the plain read, this answers when nobody is signed in. */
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
