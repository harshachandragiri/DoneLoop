import { randomBytes, scrypt, timingSafeEqual } from 'node:crypto';
import { Body, Controller, HttpCode, Inject, Injectable, Post, Req, Res } from '@nestjs/common';
import { Login, Register, type Me } from '@doneloop/shared';
import { and, eq, isNull } from 'drizzle-orm';
import type { Request, Response } from 'express';
import type { z } from 'zod';
import { DB, type Db } from '../db/db.ts';
import { users } from '../db/schema.ts';
import { AppError, parse } from '../errors.ts';
import { SessionService, toMe } from './session.ts';

/** OWASP's lower-memory setting: 32 MB for each hash, so a small server survives several sign-ins at once. */
const COST = { N: 2 ** 15, r: 8, p: 3, maxmem: 64 * 1024 * 1024 };
const derive = (password: string, salt: Buffer) => new Promise<Buffer>((done, fail) => scrypt(password.normalize('NFKC'), salt, 32, COST, (e, key) => (e ? fail(e) : done(key))));
export async function hashPassword(password: string) {
  const salt = randomBytes(16);
  return `${salt.toString('base64')}.${(await derive(password, salt)).toString('base64')}`;
}
export async function samePassword(password: string, stored: string) {
  const [salt, key] = stored.split('.').map((x) => Buffer.from(x, 'base64'));
  return timingSafeEqual(await derive(password, salt!), key!);
}
/** Compared when the email is unknown, so timing does not reveal who has an account. */
const NOBODY = `${Buffer.alloc(16).toString('base64')}.${Buffer.alloc(32).toString('base64')}`;
const COMMON = /^(password|qwerty|letmein|welcome|iloveyou|admin|abc|123)[\W\d_a-z]{0,8}$|^(.)\2+$|^0?1234567890?\d*$/i;

const WINDOW = 15 * 60_000;
@Injectable()
export class AuthService {
  /** Kept in memory, which is enough while there is one server. */
  private readonly tries = new Map<string, { n: number; until: number }>();
  constructor(@Inject(DB) private readonly db: Db) {}

  private count(key: string, most: number) {
    const now = Date.now();
    if (this.tries.size > 5000) for (const [k, v] of this.tries) if (v.until < now) this.tries.delete(k);
    const old = this.tries.get(key);
    const t = old && old.until > now ? old : { n: 0, until: now + WINDOW };
    t.n++;
    this.tries.set(key, t);
    if (t.n > most) throw new AppError(429, 'RATE_LIMITED', 'Too many tries. Wait 15 minutes, then try again.');
  }

  /** Work made in this browser before accounts were needed comes with the new account. */
  async register(earlierId: string | null, input: z.output<typeof Register>, ip: string) {
    this.count(`new ${ip}`, 20);
    const name = input.email.split('@')[0]!;
    // A name of one to three letters is inside many good passwords by chance.
    if (COMMON.test(input.password) || (name.length > 3 && input.password.toLowerCase().includes(name))) throw new AppError(400, 'WEAK_PASSWORD', 'That password is easy to guess. Use a few unrelated words.');
    const values = { email: input.email, displayName: input.displayName, passwordHash: await hashPassword(input.password) };
    const [taken] = await this.db.select({ id: users.id }).from(users).where(eq(users.email, input.email));
    if (taken) throw new AppError(409, 'EMAIL_TAKEN', 'That email already has an account. Sign in instead.');
    const [u] = earlierId ? await this.db.update(users).set(values).where(and(eq(users.id, earlierId), isNull(users.email))).returning() : await this.db.insert(users).values(values).onConflictDoNothing().returning();
    if (!u) throw new AppError(409, 'INVALID_STATE', 'This account could not be created. Try again.');
    return u;
  }

  async login({ email, password }: z.output<typeof Login>, ip: string) {
    this.count(`ip ${ip}`, 50);
    this.count(`email ${email}`, 8);
    const [u] = await this.db.select().from(users).where(eq(users.email, email));
    const ok = await samePassword(password, u?.passwordHash ?? NOBODY);
    if (!u || !ok) throw new AppError(401, 'WRONG_LOGIN', 'That email and password do not match.');
    this.tries.delete(`email ${email}`);
    return u;
  }
}

@Controller('api/v1/auth')
export class AuthController {
  constructor(
    @Inject(AuthService) private readonly auth: AuthService,
    @Inject(SessionService) private readonly sessions: SessionService,
  ) {}
  @Post('register')
  @HttpCode(200)
  async register(@Req() req: Request, @Res({ passthrough: true }) res: Response, @Body() body: unknown): Promise<Me> {
    const input = parse(Register as z.ZodType<z.output<typeof Register>>, body);
    const now = await this.sessions.find(req);
    if (now?.sample) throw new AppError(409, 'SAMPLE', 'Go back to your own work first, then create an account.');
    const user = await this.auth.register(now && !now.email ? now.id : null, input, req.ip ?? '');
    await this.sessions.signIn(req, res, user.id);
    return toMe(user);
  }
  @Post('login')
  @HttpCode(200)
  async login(@Req() req: Request, @Res({ passthrough: true }) res: Response, @Body() body: unknown): Promise<Me> {
    const user = await this.auth.login(parse(Login as z.ZodType<z.output<typeof Login>>, body), req.ip ?? '');
    await this.sessions.signIn(req, res, user.id);
    return toMe(user);
  }
  @Post('logout')
  @HttpCode(200)
  async logout(@Req() req: Request, @Res({ passthrough: true }) res: Response) {
    await this.sessions.signOut(req, res);
    return {};
  }
}
