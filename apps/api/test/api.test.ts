import type { INestApplication } from '@nestjs/common';
import { sql } from 'drizzle-orm';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createApp } from '../src/app.ts';
import { loadConfig } from '../src/config.ts';
import { account } from './account.ts';
import { DB, type Db } from '../src/db/db.ts';

const config = loadConfig();
const origin = config.WEB_ORIGIN;
let app: INestApplication;
let base: string;

beforeAll(async () => {
  app = await createApp(config);
  await app.listen(0, '127.0.0.1');
  base = await app.getUrl();
});
afterAll(() => app.close());

const learner = () => account(`${base}/api/v1`, origin);
const rename = (headers: Record<string, string>, body: unknown) =>
  fetch(`${base}/api/v1/me`, { method: 'PATCH', headers: { 'content-type': 'application/json', ...headers }, body: JSON.stringify(body) });

describe('sessions', () => {
  it('signs a new account in and recognises it again', async () => {
    const a = await learner();
    expect(a.setCookie).toMatch(/HttpOnly/i);
    expect(a.setCookie).toMatch(/SameSite=Lax/i);
    const again = await fetch(`${base}/api/v1/me`, { headers: { cookie: a.cookie } });
    expect(await again.json()).toEqual(a.me);
    expect(again.headers.get('set-cookie')).toBeNull();
  });

  it('keeps two learners separate', async () => {
    const [a, b] = await Promise.all([learner(), learner()]);
    expect(a.me.id).not.toBe(b.me.id);
    expect((await rename({ cookie: a.cookie, origin }, { displayName: 'Asha' })).status).toBe(200);
    const seenByB = (await (await fetch(`${base}/api/v1/me`, { headers: { cookie: b.cookie } })).json()) as { displayName: string };
    expect(seenByB.displayName).toBe('Learner');
  });

  it('stores only a hash of the session token', async () => {
    const { cookie } = await learner();
    const rows = await app.get<Db>(DB).execute(sql`select token_hash from auth_sessions`);
    expect(JSON.stringify(rows)).not.toContain(cookie.split('=')[1]);
  });
});

describe('request rules', () => {
  it('rejects changes from another site or with no origin', async () => {
    const { cookie } = await learner();
    expect((await rename({ cookie, origin: 'https://evil.example' }, { displayName: 'x' })).status).toBe(403);
    expect((await rename({ cookie }, { displayName: 'x' })).status).toBe(403);
  });

  it('requires a session for protected routes', async () => {
    expect((await fetch(`${base}/api/v1/integrations/sarvam`)).status).toBe(401);
    expect((await rename({ origin }, { displayName: 'x' })).status).toBe(401);
  });

  it('does nothing without an account, and makes no session by itself', async () => {
    for (const path of ['me', 'goal', 'documents', 'checks', 'runs', 'reminders']) {
      const res = await fetch(`${base}/api/v1/${path}`);
      expect([path, res.status, res.headers.get('set-cookie')]).toEqual([path, 401, null]);
    }
    const post = (path: string, body: object) => fetch(`${base}/api/v1/${path}`, { method: 'POST', headers: { origin, 'content-type': 'application/json' }, body: JSON.stringify(body) });
    expect((await post('assistant', {})).status).toBe(401);
    expect((await post('goals', {})).status).toBe(401);
  });

  it('returns the standard error for bad input and unknown fields', async () => {
    const { cookie } = await learner();
    for (const body of [{ displayName: '  ' }, { displayName: 'ok', id: 'x' }]) {
      const res = await rename({ cookie, origin }, body);
      expect(res.status).toBe(400);
      const { error } = (await res.json()) as { error: { code: string; correlationId: string } };
      expect(error.code).toBe('VALIDATION_FAILED');
      expect(error.correlationId).toBe(res.headers.get('x-correlation-id'));
    }
  });

  it('answers strange input with a clear error, never a crash', async () => {
    const { cookie } = await learner();
    let nested: unknown = 'x';
    for (let i = 0; i < 2000; i++) nested = [nested];
    expect((await rename({ cookie, origin }, { displayName: nested })).status).toBe(400);
    expect((await rename({ cookie, origin }, { displayName: 'half \ud83d emoji' })).status).toBe(400);
    expect((await rename({ cookie, origin }, { displayName: 'null \u0000 character' })).status).toBe(400);
    expect((await fetch(`${base}/api/v1/goals/%00`, { headers: { cookie } })).status).toBe(400);
  });

  it('reports a missing Sarvam key without pretending to work', async () => {
    const { cookie } = await learner();
    const res = await fetch(`${base}/api/v1/integrations/sarvam/check`, { method: 'POST', headers: { cookie, origin } });
    expect(await res.json()).toMatchObject({ configured: false, lastCheck: { ok: false, detail: 'SARVAM_API_KEY is not set' } });
  });
});

it('has vector search available', async () => {
  const r = await app.get<Db>(DB).execute(sql`select '[1,0]'::vector <=> '[0,1]'::vector as d`);
  expect(Number((r as unknown as { rows: { d: number }[] }).rows[0]!.d)).toBeCloseTo(1);
});
