import { randomBytes, scrypt, timingSafeEqual } from 'node:crypto';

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
