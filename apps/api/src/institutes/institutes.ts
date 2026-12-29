import { randomBytes } from 'node:crypto';
import { Body, Controller, Delete, Get, HttpCode, Inject, Injectable, Param, ParseUUIDPipe, Patch, Post, Req } from '@nestjs/common';
import { DEMO_EMAILS, AddStudent, EditInstitute, MovePeople, SaveGroup, NewInstitute, NewPerson, NewStudent, NewStudents, type Activity, type Group, type InstituteDetail, type InstituteName, type InstituteRow, type NewLogin, type NewLogins, type Person, type Platform } from '@doneloop/shared';
import { and, asc, desc, eq, inArray, isNull, sql, notInArray } from 'drizzle-orm';
import type { Request } from 'express';
import type { z } from 'zod';
import { DB, type Db } from '../db/db.ts';
import { activity, courses, groups, institutes, modelCalls, users } from '../db/schema.ts';
import { AppError, parse } from '../errors.ts';
import { MONTH } from '../runs/prices.ts';
import { hashPassword } from '../session/password.ts';
import { SessionService, toMe, type User } from '../session/session.ts';

/** Letters and digits that are not mistaken for each other when copied from paper. */
const LETTERS = 'abcdefghjkmnpqrstuvwxyzACDEFGHJKLMNPQRTUVWXY34679';
/** 14 random characters. Bytes that would favour some letters are thrown away. */
export function temporaryPassword(): string {
  let s = '';
  const most = 256 - (256 % LETTERS.length);
  while (s.length < 14) for (const b of randomBytes(20)) if (b < most && s.length < 14) s += LETTERS[b % LETTERS.length];
  return s;
}
export const joinToken = () => randomBytes(24).toString('base64url');
const person = (u: typeof users.$inferSelect): Person => ({ id: u.id, name: u.displayName, email: u.email, role: u.role, groupId: u.groupId, managed: u.managed, createdAt: u.createdAt.toISOString(), lastActiveAt: u.lastActiveAt?.toISOString() ?? null });
const nameOf = (i: typeof institutes.$inferSelect): InstituteName => ({ id: i.id, name: i.name, kind: i.kind, city: i.city, paused: i.paused, sample: i.sample });
const taken = (e: unknown) => ((e as { cause?: { code?: string } }).cause?.code ?? (e as { code?: string }).code) === '23505';
const iso = (d: unknown) => (d ? new Date(d as string).toISOString() : null);
const WEEK = sql`now() - interval '7 days'`;

type Actor = Pick<User, 'id' | 'displayName'>;
type Student = z.output<typeof NewStudent>;

/**
 * Institutes and the people in them. Every method that touches one institute takes its id first and keeps it in the query,
 * so an id from another institute finds nothing. The controllers decide where that id may come from.
 */
@Injectable()
export class InstituteService {
  constructor(
    @Inject(DB) private readonly db: Db,
    @Inject(SessionService) private readonly sessions: SessionService,
  ) {}

  async log(instituteId: string, actor: Actor, action: string, about = '') {
    await this.db.insert(activity).values({ instituteId, actorId: actor.id, actor: actor.displayName, action, about });
  }
  async activity(instituteId: string, limit = 50): Promise<Activity[]> {
    const rows = await this.db.select().from(activity).where(eq(activity.instituteId, instituteId)).orderBy(desc(activity.createdAt)).limit(limit);
    return rows.map((a) => ({ at: a.createdAt.toISOString(), who: a.actor, action: a.action, about: a.about }));
  }

  /** Names and counts. What people study, ask or answer is not here. */
  async list(only?: string): Promise<InstituteRow[]> {
    const [rows, people, set, spent] = await Promise.all([
      this.db.select().from(institutes).where(and(eq(institutes.visitor, false), only ? eq(institutes.id, only) : undefined)).orderBy(asc(institutes.name)),
      this.db.select({
        id: users.instituteId,
        admins: sql<number>`count(*) filter (where ${users.role} = 'admin')::int`,
        students: sql<number>`count(*) filter (where ${users.role} = 'learner')::int`,
        active: sql<number>`count(*) filter (where ${users.lastActiveAt} > ${WEEK})::int`,
        last: sql<string | null>`max(${users.lastActiveAt})`,
      }).from(users).where(only ? eq(users.instituteId, only) : sql`${users.instituteId} is not null`).groupBy(users.instituteId),
      this.db.select({ id: courses.instituteId, n: sql<number>`count(*)::int` }).from(courses).where(and(eq(courses.status, 'published'), only ? eq(courses.instituteId, only) : undefined)).groupBy(courses.instituteId),
      this.db.select({ id: users.instituteId, inr: sql<number>`sum(${modelCalls.costInr})::float8`, month: sql<number>`coalesce(sum(${modelCalls.costInr}) filter (where ${modelCalls.createdAt} >= ${MONTH}), 0)::float8` }).from(modelCalls).innerJoin(users, eq(users.id, modelCalls.userId)).where(only ? eq(users.instituteId, only) : sql`${users.instituteId} is not null`).groupBy(users.instituteId),
    ]);
    return rows.map((i) => {
      const p = people.find((x) => x.id === i.id);
      return { ...nameOf(i), createdAt: i.createdAt.toISOString(), admins: p?.admins ?? 0, students: p?.students ?? 0, active: p?.active ?? 0, lastActiveAt: iso(p?.last), courses: set.find((c) => c.id === i.id)?.n ?? 0, costInr: spent.find((c) => c.id === i.id)?.inr ?? 0, monthInr: spent.find((c) => c.id === i.id)?.month ?? 0, margin: i.margin, aiLimit: i.aiLimit };
    });
  }
  async platform(): Promise<Platform> {
    const [list, [alone], [spent]] = await Promise.all([
      this.list(),
      this.db.select({ n: sql<number>`count(*)::int`, active: sql<number>`count(*) filter (where ${users.lastActiveAt} > ${WEEK})::int` }).from(users).where(and(isNull(users.instituteId), eq(users.role, 'learner'), eq(users.sample, false), sql`${users.email} is not null`, notInArray(users.email, DEMO_EMAILS))),
      this.db.select({ inr: sql<number>`coalesce(sum(${modelCalls.costInr}), 0)::float8` }).from(modelCalls),
    ]);
    return { institutes: list, individuals: alone!.n, individualsActive: alone!.active, costInr: spent!.inr };
  }
  private async one(id: string): Promise<InstituteRow> {
    const [row] = await this.list(id);
    if (!row) throw new AppError(404, 'NOT_FOUND', 'That institute does not exist.');
    return row;
  }
  async detail(id: string): Promise<InstituteDetail> {
    const institute = await this.one(id);
    const [people, log] = await Promise.all([this.people(id), this.activity(id)]);
    return { institute, people, activity: log };
  }

  async create(actor: Actor, input: NewInstitute): Promise<InstituteRow> {
    const [i] = await this.db.insert(institutes).values({ ...input, joinToken: joinToken() }).onConflictDoNothing().returning({ id: institutes.id });
    if (!i) throw new AppError(409, 'NAME_TAKEN', 'There is already an institute with that name in that city.');
    await this.log(i.id, actor, 'Created the institute');
    return this.one(i.id);
  }
  async edit(actor: Actor, id: string, input: EditInstitute): Promise<InstituteRow> {
    const before = await this.one(id);
    if (Object.keys(input).length) {
      await this.db.update(institutes).set(input).where(eq(institutes.id, id)).catch((e: unknown) => {
        if (taken(e)) throw new AppError(409, 'NAME_TAKEN', 'There is already an institute with that name in that city.');
        throw e;
      });
    }
    if (input.paused !== undefined && input.paused !== before.paused) await this.log(id, actor, input.paused ? 'Paused the institute' : 'Started the institute again');
    if ((input.margin !== undefined && input.margin !== before.margin) || (input.aiLimit !== undefined && input.aiLimit !== before.aiLimit)) await this.log(id, actor, 'Changed the AI price or limit');
    if (input.name || input.kind || input.city) await this.log(id, actor, 'Changed the institute details');
    return this.one(id);
  }

  async people(instituteId: string): Promise<Person[]> {
    const rows = await this.db.select().from(users).where(eq(users.instituteId, instituteId)).orderBy(asc(users.role), asc(users.displayName));
    return rows.map(person);
  }
  private async member(instituteId: string, id: string, only?: 'learner') {
    const [u] = await this.db.select().from(users).where(and(eq(users.id, id), eq(users.instituteId, instituteId), only ? eq(users.role, only) : undefined));
    if (!u) throw new AppError(404, 'NOT_FOUND', 'That person is not in this institute.');
    return u;
  }

  /** Checks that a group belongs to this institute. Null is always fine. */
  async group(instituteId: string, id: string | null): Promise<string | null> {
    if (!id) return null;
    const [g] = await this.db.select({ name: groups.name }).from(groups).where(and(eq(groups.instituteId, instituteId), eq(groups.id, id)));
    if (!g) throw new AppError(404, 'NOT_FOUND', 'That group does not exist.');
    return g.name;
  }
  async groups(instituteId: string): Promise<Group[]> {
    const [list, people, set] = await Promise.all([
      this.db.select({ id: groups.id, name: groups.name }).from(groups).where(eq(groups.instituteId, instituteId)).orderBy(asc(groups.name)),
      this.db.select({ id: users.groupId, n: sql<number>`count(*)::int` }).from(users).where(and(eq(users.instituteId, instituteId), eq(users.role, 'learner'))).groupBy(users.groupId),
      this.db.select({ id: courses.groupId, n: sql<number>`count(*)::int` }).from(courses).where(eq(courses.instituteId, instituteId)).groupBy(courses.groupId),
    ]);
    return list.map((g) => ({ ...g, learners: people.find((p) => p.id === g.id)?.n ?? 0, courses: set.find((c) => c.id === g.id)?.n ?? 0 }));
  }
  async saveGroup(actor: Actor, instituteId: string, id: string | null, { name }: SaveGroup): Promise<Group> {
    const before = await this.group(instituteId, id);
    const write = id ? this.db.update(groups).set({ name }).where(and(eq(groups.instituteId, instituteId), eq(groups.id, id))).returning({ id: groups.id }) : this.db.insert(groups).values({ instituteId, name }).returning({ id: groups.id });
    const [g] = await write.catch((e: unknown) => {
      if (taken(e)) throw new AppError(409, 'NAME_TAKEN', 'That name is already used.');
      throw e;
    });
    await this.log(instituteId, actor, before ? `Renamed ${before}` : 'Added', name);
    return (await this.groups(instituteId)).find((x) => x.id === g!.id)!;
  }
  /** Its people stay, in no group. A course for it would silently become one for everyone, so those have to be moved first. */
  async removeGroup(actor: Actor, instituteId: string, id: string) {
    const name = await this.group(instituteId, id);
    const [c] = await this.db.select({ title: courses.title }).from(courses).where(and(eq(courses.instituteId, instituteId), eq(courses.groupId, id))).limit(1);
    if (c) throw new AppError(409, 'IN_USE', `${c.title} is for ${name}. Choose another one for it first.`);
    await this.db.transaction(async (tx) => {
      await tx.update(users).set({ groupId: null }).where(and(eq(users.instituteId, instituteId), eq(users.groupId, id)));
      await tx.delete(groups).where(and(eq(groups.instituteId, instituteId), eq(groups.id, id)));
    });
    await this.log(instituteId, actor, 'Deleted', name!);
  }
  async move(actor: Actor, instituteId: string, { people, groupId }: MovePeople) {
    const name = await this.group(instituteId, groupId);
    const moved = await this.db.update(users).set({ groupId }).where(and(eq(users.instituteId, instituteId), eq(users.role, 'learner'), inArray(users.id, people))).returning({ name: users.displayName });
    if (!moved.length) throw new AppError(404, 'NOT_FOUND', 'That person is not in this institute.');
    await this.log(instituteId, actor, name ? `Moved to ${name}` : 'Took out of a group', moved.length === 1 ? moved[0]!.name : `${moved.length} people`);
  }

  /** A demo class is open to every visitor, so it cannot make accounts or passwords, or take in real people. */
  private async real(instituteId: string) {
    const [i] = await this.db.select({ visitor: institutes.visitor }).from(institutes).where(eq(institutes.id, instituteId));
    if (i?.visitor) throw new AppError(409, 'SAMPLE', 'This is a demo class, so people and passwords cannot be added. In your own institute, you get a temporary password for each student here.');
  }

  /** An email that already has an account is never taken over. That person joins by themselves. */
  private async make(instituteId: string, { name, email }: Student, role: 'learner' | 'admin', groupId: string | null = null): Promise<NewLogin> {
    const password = temporaryPassword();
    const [u] = await this.db.insert(users).values({ displayName: name, email, role, instituteId, groupId, managed: true, mustChangePassword: true, passwordHash: await hashPassword(password) }).onConflictDoNothing().returning();
    if (!u) throw new AppError(409, 'EMAIL_TAKEN', role === 'admin' ? 'That email already has an account. Use another email for this admin.' : 'That email already has an account. Send them the join link instead.');
    return { person: person(u), password };
  }
  async add(actor: Actor, instituteId: string, input: Student & { role: 'learner' | 'admin'; groupId?: string | null }): Promise<NewLogin> {
    await this.real(instituteId);
    await this.one(instituteId);
    await this.group(instituteId, input.groupId ?? null);
    const made = await this.make(instituteId, input, input.role, input.groupId);
    await this.log(instituteId, actor, input.role === 'admin' ? 'Added an admin' : 'Added a student', input.name);
    return made;
  }
  async addMany(actor: Actor, instituteId: string, people: Student[], groupId: string | null = null): Promise<NewLogins> {
    await this.real(instituteId);
    await this.group(instituteId, groupId);
    const out: NewLogins = { added: [], refused: [] };
    const seen = new Set<string>();
    for (const p of people) {
      if (seen.has(p.email)) out.refused.push({ email: p.email, why: 'Listed twice.' });
      else {
        seen.add(p.email);
        await this.make(instituteId, p, 'learner', groupId).then((m) => out.added.push(m), (e: unknown) => {
          if (!(e instanceof AppError)) throw e;
          out.refused.push({ email: p.email, why: e.message });
        });
      }
    }
    if (out.added.length) await this.log(instituteId, actor, `Added ${out.added.length} students`);
    return out;
  }
  /** Only for accounts the institute made. Otherwise a teacher could take over someone's own account. */
  async reset(actor: Actor, instituteId: string, id: string, only?: 'learner'): Promise<NewLogin> {
    await this.real(instituteId);
    const u = await this.member(instituteId, id, only);
    if (!u.managed) throw new AppError(409, 'NOT_MANAGED', 'They joined with their own account, so only they can change its password.');
    const password = temporaryPassword();
    await this.db.update(users).set({ passwordHash: await hashPassword(password), mustChangePassword: true }).where(and(eq(users.id, id), eq(users.instituteId, instituteId)));
    await this.sessions.endAll(id);
    await this.log(instituteId, actor, 'Gave a new temporary password', u.displayName);
    return { person: person(u), password };
  }
  /** Ends the membership. The account and its work stay with the person. */
  async remove(actor: Actor, instituteId: string, id: string, only?: 'learner') {
    const u = await this.member(instituteId, id, only);
    await this.db.update(users).set({ instituteId: null, groupId: null, managed: false, role: 'learner' }).where(and(eq(users.id, id), eq(users.instituteId, instituteId)));
    await this.log(instituteId, actor, u.role === 'admin' ? 'Removed an admin' : 'Removed a student', u.displayName);
  }

  async link(instituteId: string): Promise<string> {
    const [i] = await this.db.select({ t: institutes.joinToken }).from(institutes).where(eq(institutes.id, instituteId));
    return i!.t;
  }
  async newLink(actor: Actor, instituteId: string): Promise<string> {
    const token = joinToken();
    await this.db.update(institutes).set({ joinToken: token }).where(eq(institutes.id, instituteId));
    await this.log(instituteId, actor, 'Made a new join link');
    return token;
  }
  async invited(token: string): Promise<InstituteName> {
    const [i] = await this.db.select().from(institutes).where(eq(institutes.joinToken, token));
    if (!i || i.paused || i.visitor) throw new AppError(404, 'NOT_FOUND', 'This join link no longer works. Ask your teacher for a new one.');
    return nameOf(i);
  }
  async join(user: User, token: string) {
    if (user.sample) throw new AppError(409, 'SAMPLE', 'A sample learner cannot join an institute.');
    if (user.instituteId) throw new AppError(409, 'INVALID_STATE', `You are already in ${user.institute!.name}. Leave it first.`);
    const i = await this.invited(token);
    const [u] = await this.db.update(users).set({ instituteId: i.id }).where(and(eq(users.id, user.id), isNull(users.instituteId), eq(users.role, 'learner'))).returning({ id: users.id });
    if (!u) throw new AppError(409, 'INVALID_STATE', 'You could not join. Reload the page and try again.');
    await this.log(i.id, user, 'Joined with the link', user.displayName);
  }
  async leave(user: User) {
    if (!user.institute) throw new AppError(409, 'INVALID_STATE', 'You are not in an institute.');
    if (user.managed) throw new AppError(409, 'MANAGED', `${user.institute.name} made this account. Ask your teacher to remove it from the class.`);
    await this.db.update(users).set({ instituteId: null, groupId: null }).where(eq(users.id, user.id));
    await this.log(user.institute.id, user, 'Left the institute', user.displayName);
  }
}

/** Every institute. Only for super admins. */
@Controller('api/v1/super')
export class SuperController {
  constructor(
    @Inject(InstituteService) private readonly institutes: InstituteService,
    @Inject(SessionService) private readonly sessions: SessionService,
  ) {}
  private who = (req: Request) => this.sessions.require(req, ['super']);

  @Get('institutes')
  async list(@Req() req: Request) {
    await this.who(req);
    return this.institutes.platform();
  }
  @Post('institutes')
  @HttpCode(200)
  async create(@Req() req: Request, @Body() body: unknown) {
    return this.institutes.create(await this.who(req), parse(NewInstitute, body));
  }
  @Get('institutes/:id')
  async one(@Req() req: Request, @Param('id', ParseUUIDPipe) id: string) {
    await this.who(req);
    return this.institutes.detail(id);
  }
  @Patch('institutes/:id')
  async edit(@Req() req: Request, @Param('id', ParseUUIDPipe) id: string, @Body() body: unknown) {
    return this.institutes.edit(await this.who(req), id, parse(EditInstitute, body));
  }
  @Post('institutes/:id/people')
  @HttpCode(200)
  async add(@Req() req: Request, @Param('id', ParseUUIDPipe) id: string, @Body() body: unknown) {
    return this.institutes.add(await this.who(req), id, parse(NewPerson as z.ZodType<z.output<typeof NewPerson>>, body));
  }
  @Post('institutes/:id/people/:person/password')
  @HttpCode(200)
  async reset(@Req() req: Request, @Param('id', ParseUUIDPipe) id: string, @Param('person', ParseUUIDPipe) who: string) {
    return this.institutes.reset(await this.who(req), id, who);
  }
  @Delete('institutes/:id/people/:person')
  async remove(@Req() req: Request, @Param('id', ParseUUIDPipe) id: string, @Param('person', ParseUUIDPipe) who: string) {
    await this.institutes.remove(await this.who(req), id, who);
    return {};
  }
}

/** One institute: the admin's own. No address here takes an institute id. */
@Controller('api/v1/institute')
export class InstituteController {
  constructor(
    @Inject(InstituteService) private readonly institutes: InstituteService,
    @Inject(SessionService) private readonly sessions: SessionService,
  ) {}
  @Get()
  async mine(@Req() req: Request) {
    const { user, instituteId } = await this.sessions.admin(req);
    return { institute: toMe(user).institute, joinToken: await this.institutes.link(instituteId) };
  }
  @Get('people')
  async people(@Req() req: Request) {
    return { items: await this.institutes.people((await this.sessions.admin(req)).instituteId) };
  }
  @Post('people')
  @HttpCode(200)
  async add(@Req() req: Request, @Body() body: unknown) {
    const { user, instituteId } = await this.sessions.admin(req);
    return this.institutes.add(user, instituteId, { ...parse(AddStudent as z.ZodType<z.output<typeof AddStudent>>, body), role: 'learner' });
  }
  @Post('people/list')
  @HttpCode(200)
  async addMany(@Req() req: Request, @Body() body: unknown) {
    const { user, instituteId } = await this.sessions.admin(req);
    const { people, groupId } = parse(NewStudents as z.ZodType<z.output<typeof NewStudents>>, body);
    return this.institutes.addMany(user, instituteId, people, groupId);
  }
  @Post('people/move')
  @HttpCode(200)
  async move(@Req() req: Request, @Body() body: unknown) {
    const { user, instituteId } = await this.sessions.admin(req);
    await this.institutes.move(user, instituteId, parse(MovePeople, body));
    return {};
  }
  @Get('groups')
  async groups(@Req() req: Request) {
    return { items: await this.institutes.groups((await this.sessions.admin(req)).instituteId) };
  }
  @Post('groups')
  @HttpCode(200)
  async addGroup(@Req() req: Request, @Body() body: unknown) {
    const { user, instituteId } = await this.sessions.admin(req);
    return this.institutes.saveGroup(user, instituteId, null, parse(SaveGroup, body));
  }
  @Patch('groups/:id')
  async renameGroup(@Req() req: Request, @Param('id', ParseUUIDPipe) id: string, @Body() body: unknown) {
    const { user, instituteId } = await this.sessions.admin(req);
    return this.institutes.saveGroup(user, instituteId, id, parse(SaveGroup, body));
  }
  @Delete('groups/:id')
  async removeGroup(@Req() req: Request, @Param('id', ParseUUIDPipe) id: string) {
    const { user, instituteId } = await this.sessions.admin(req);
    await this.institutes.removeGroup(user, instituteId, id);
    return {};
  }
  @Post('people/:person/password')
  @HttpCode(200)
  async reset(@Req() req: Request, @Param('person', ParseUUIDPipe) who: string) {
    const { user, instituteId } = await this.sessions.admin(req);
    return this.institutes.reset(user, instituteId, who, 'learner');
  }
  @Delete('people/:person')
  async remove(@Req() req: Request, @Param('person', ParseUUIDPipe) who: string) {
    const { user, instituteId } = await this.sessions.admin(req);
    await this.institutes.remove(user, instituteId, who, 'learner');
    return {};
  }
  @Post('link')
  @HttpCode(200)
  async link(@Req() req: Request) {
    const { user, instituteId } = await this.sessions.admin(req);
    return { institute: toMe(user).institute, joinToken: await this.institutes.newLink(user, instituteId) };
  }
  @Get('activity')
  async activity(@Req() req: Request) {
    return { items: await this.institutes.activity((await this.sessions.admin(req)).instituteId) };
  }
}

@Controller('api/v1/join')
export class JoinController {
  constructor(
    @Inject(InstituteService) private readonly institutes: InstituteService,
    @Inject(SessionService) private readonly sessions: SessionService,
  ) {}
  /** Leaving is a wish of the person, so the institute does not have to agree. */
  @Delete()
  async leave(@Req() req: Request) {
    await this.institutes.leave(await this.sessions.require(req));
    return {};
  }
  @Get(':token')
  async look(@Req() req: Request, @Param('token') token: string) {
    await this.sessions.require(req, ['learner', 'admin', 'super']);
    return this.institutes.invited(token);
  }
  @Post(':token')
  @HttpCode(200)
  async join(@Req() req: Request, @Param('token') token: string) {
    await this.institutes.join(await this.sessions.require(req), token);
    return {};
  }
}
