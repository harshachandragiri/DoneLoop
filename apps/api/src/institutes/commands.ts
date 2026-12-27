/**
 * Work that is only possible on the server itself. Stop DoneLoop first when it uses the embedded database.
 *   pnpm --filter @doneloop/api super <email> "<name>"   makes a super admin and prints a temporary password
 *   pnpm --filter @doneloop/api seed                     adds the made-up institutes, for trying things out
 */
import { randomBytes } from 'node:crypto';
import { NewStudent } from '@doneloop/shared';
import { loadConfig } from '../config.ts';
import { openDb } from '../db/db.ts';
import { users } from '../db/schema.ts';
import { hashPassword } from '../session/password.ts';
import { temporaryPassword } from './institutes.ts';
import { seedInstitutes } from './seed.ts';

const [what, email, name] = process.argv.slice(2);
const config = loadConfig();
if (what === 'super') {
  const input = NewStudent.safeParse({ email, name });
  if (!input.success) throw new Error('Use: super <email> "<name>"');
  const { db, close } = await openDb(config);
  const password = temporaryPassword();
  const [u] = await db.insert(users).values({ email: input.data.email, displayName: input.data.name, role: 'super', mustChangePassword: true, passwordHash: await hashPassword(password) }).onConflictDoNothing().returning({ id: users.id });
  await close();
  if (!u) throw new Error('That email already has an account. Use another one.');
  console.log(`Super admin made. Temporary password, shown once: ${password}`);
} else if (what === 'seed') {
  if (config.NODE_ENV === 'production') throw new Error('Made-up institutes are not added to the live site.');
  const { db, close } = await openDb(config);
  const password = process.env.SEED_PASSWORD ?? randomBytes(9).toString('base64url');
  const made = await seedInstitutes(db, await hashPassword(password));
  await close();
  console.log(made.length ? `Added ${made.length} institutes. Everyone in them signs in with: ${password}\n${made.map((m) => `${m.name}: ${m.admin} (admin), ${m.students} students`).join('\n')}` : 'They are all there already.');
} else throw new Error('Use: super <email> "<name>", or seed');
