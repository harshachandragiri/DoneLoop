let made = 0;
/** A new account from its own address, so the sign-up limit does not get in the way. */
export async function account(base: string, origin: string): Promise<{ cookie: string; setCookie: string; me: { id: string; displayName: string } }> {
  const n = ++made;
  const res = await fetch(`${base}/auth/register`, { method: 'POST', headers: { origin, 'content-type': 'application/json', 'x-forwarded-for': `10.1.${n >> 8}.${n & 255}` }, body: JSON.stringify({ email: `learner${n}@example.com`, password: 'quiet river lantern', displayName: 'Learner' }) });
  if (!res.ok) throw new Error(`No account: ${res.status}`);
  const setCookie = res.headers.getSetCookie().find((c) => c.startsWith('dl_session='))!;
  return { setCookie, cookie: setCookie.split(';')[0]!, me: (await res.json()) as { id: string; displayName: string } };
}
