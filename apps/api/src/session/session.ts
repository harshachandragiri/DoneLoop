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

function readCookie(req: Request): string | undefined {
  for (const part of (req.headers.cookie ?? '').split(';')) {
    const [k, v] = part.trim().split('=');
    if (k === COOKIE && v) return v;
  }
  return undefined;
}

type User = typeof users.$inferSelect;
export const toMe = (u: User): Me => ({ id: u.id, displayName: u.displayName, createdAt: u.createdAt.toISOString() });

/** Guest sessions: each browser gets its own private account. Only the token's hash is stored. */
@Injectable()
export class SessionService {
  constructor(@Inject(DB) private readonly db: Db) {}

  async find(req: Request): Promise<User | null> {
    const token = readCookie(req);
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

  async start(res: Response): Promise<User> {
    const token = randomBytes(32).toString('base64url');
    const expiresAt = new Date(Date.now() + DAYS * 864e5);
    const user = await this.db.transaction(async (tx) => {
      const [u] = await tx.insert(users).values({ displayName: 'Learner' }).returning();
      if (!u) throw new Error('User was not created');
      await tx.insert(authSessions).values({ userId: u.id, tokenHash: hash(token), expiresAt });
      return u;
    });
    res.cookie(COOKIE, token, { httpOnly: true, sameSite: 'lax', secure: process.env.NODE_ENV === 'production', expires: expiresAt, path: '/' });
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
    return toMe((await this.sessions.find(req)) ?? (await this.sessions.start(res)));
  }

  @Patch()
  async update(@Req() req: Request, @Body() body: unknown): Promise<Me> {
    const user = await this.sessions.require(req);
    const [u] = await this.db.update(users).set(parse(UpdateMe, body)).where(eq(users.id, user.id)).returning();
    return toMe(u ?? user);
  }
}
