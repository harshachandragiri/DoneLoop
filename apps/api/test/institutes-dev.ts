/**
 * The real app with the made-up institutes in a temporary database, to try every role: `pnpm dev:institutes`.
 * With TRY_DATA, a folder, everything is kept there and is still there after a restart.
 * The AI is simulated unless REAL_AI=1. Everyone signs in with TRY_PASSWORD, and the super admin is super@doneloop.example.
 */
import { existsSync } from 'node:fs';
import { createApp } from '../src/app.ts';
import { loadConfig, ROOT } from '../src/config.ts';
import { DB, type Db } from '../src/db/db.ts';
import { users } from '../src/db/schema.ts';
import { seedInstitutes } from '../src/institutes/seed.ts';
import { SampleService } from '../src/sample/sample.ts';
import { hashPassword } from '../src/session/password.ts';
import { simulator } from './simulator.ts';

const real = process.env.REAL_AI === '1';
if (real && existsSync(`${ROOT}.env`)) process.loadEnvFile(`${ROOT}.env`);
// Never the real database: test mode keeps everything in memory.
process.env.NODE_ENV = 'test';
delete process.env.DATABASE_URL;
const port = Number(process.env.TRY_PORT ?? 53111);
const config = { ...loadConfig(), API_PORT: port, WEB_ORIGIN: `http://127.0.0.1:${port}`, DATABASE_URL: undefined, DATA_DIR: process.env.TRY_DATA, ...(!real && { SARVAM_API_KEY: 'simulated' }) };
config.DEMO_PASSWORD = process.env.TRY_PASSWORD;
const app = await createApp(config, real ? fetch : simulator().fetch);
const password = process.env.TRY_PASSWORD;
if (!password) throw new Error('Set TRY_PASSWORD, which everyone will sign in with.');
const db = app.get<Db>(DB);
const hash = await hashPassword(password);
const started = Date.now();
const made = await seedInstitutes(db, hash);
await db.insert(users).values({ email: 'super@doneloop.example', displayName: 'Super admin', role: 'super', passwordHash: hash }).onConflictDoNothing();
// The demo learners and the demo teacher, with the same password.
await app.get(SampleService).accounts(password);
await app.listen(port, '127.0.0.1');
console.log(JSON.stringify({ level: 'info', msg: 'API ready with made-up institutes', port, ai: real ? 'real' : 'simulated', institutes: made.length, seedMs: Date.now() - started }));
for (const m of made) console.log(`${m.name}: ${m.admin}, ${m.students} students`);
