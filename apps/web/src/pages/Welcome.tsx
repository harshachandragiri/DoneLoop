import { DEMOS, type DemoId } from '@doneloop/shared';
import { useMutation, useQuery } from '@tanstack/react-query';
import { useEffect, useState, type FormEvent } from 'react';
import { api } from '../api.ts';
import { timezone } from '../format.ts';
import { Button, ErrorNote, Icon } from '../ui/kit.tsx';
import { Terrain } from '../ui/Terrain.tsx';

/** A full reload drops everything cached for whoever was here before. */
const enter = () => window.location.assign('/');
const FIELD = 'h-12 w-full rounded-xl border border-line bg-well px-4 font-normal';

export function Welcome() {
  const [mode, setMode] = useState<'new' | 'back'>('new');
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [shown, setShown] = useState(false);
  const now = useQuery({ queryKey: ['current'], queryFn: api.current }).data;
  const guest = now && !now.email && !now.sample;
  const join = useMutation({ mutationFn: async () => {
      if (mode === 'back') return api.login({ email, password });
      // The new account belongs to this visitor, not to the sample learner they are looking at.
      if (now?.sample) await api.closeSample();
      return api.register({ email, password, displayName: name });
    }, onSuccess: enter });
  const look = useMutation({
    mutationFn: async (who: DemoId | null) => {
      const me = await api.me();
      if (!who) return;
      if (me.sample) await api.closeSample();
      await api.openSample(timezone(), who);
    },
    onSuccess: enter,
  });
  useEffect(() => {
    document.title = 'Welcome | DoneLoop';
  }, []);
  const pick = (m: typeof mode) => {
    setMode(m);
    join.reset();
  };
  const busy = join.isPending || join.isSuccess || look.isPending || look.isSuccess;
  return (
    <>
      <Terrain />
      <main className="mx-auto flex min-h-dvh w-full max-w-[1120px] flex-col justify-center gap-8 p-5 py-10 sm:p-8">
        <div className="grid items-center gap-x-14 gap-y-8 lg:grid-cols-[minmax(0,1fr)_minmax(340px,420px)]">
          <header>
            <p className="flex items-center gap-2.5 text-[21px] font-bold"><span className="text-accent"><Icon name="vessel" size={26} /></span>DoneLoop</p>
            <h1 className="mt-6 max-w-[14ch] text-[38px] leading-[1.05] font-bold tracking-[-0.02em] sm:text-[54px]">Finish a topic only when you can prove it.</h1>
            <p className="mt-4 max-w-[46ch] text-lg text-mute">Say what you want to learn. DoneLoop plans your days, then asks you to explain each topic back, in your own language.</p>
          </header>
          <section aria-labelledby="join" className="glass p-5 sm:p-6">
            <h2 id="join" className="text-xl font-semibold">{mode === 'new' ? 'Create your account' : 'Sign in'}</h2>
            {guest && <p className="mt-1 text-[15px] text-mute">{mode === 'new' ? 'The work you did as a guest comes with you.' : 'Work you did as a guest stays behind. To keep it, create an account instead.'}</p>}
            <form className="mt-4 flex flex-col gap-3.5" onSubmit={(e: FormEvent) => { e.preventDefault(); join.mutate(); }}>
              {mode === 'new' && <label className="flex flex-col gap-1.5 font-medium">Name<input className={FIELD} value={name} maxLength={60} required autoComplete="name" onChange={(e) => setName(e.target.value)} /></label>}
              <label className="flex flex-col gap-1.5 font-medium">Email<input className={FIELD} type="email" value={email} maxLength={200} required autoComplete="email" onChange={(e) => setEmail(e.target.value)} /></label>
              <div className="flex flex-col gap-1.5">
                <span className="flex items-end justify-between"><label htmlFor="password" className="font-medium">Password</label><button type="button" className="text-sm font-semibold text-accent" aria-pressed={shown} onClick={() => setShown(!shown)}>{shown ? 'Hide' : 'Show'}</button></span>
                <input id="password" className={FIELD} type={shown ? 'text' : 'password'} value={password} minLength={mode === 'new' ? 10 : 1} maxLength={200} required autoComplete={mode === 'new' ? 'new-password' : 'current-password'} aria-describedby="password-hint" onChange={(e) => setPassword(e.target.value)} />
                <p id="password-hint" className="text-sm text-mute">{mode === 'new' ? 'At least 10 characters. It cannot be reset yet, so save it somewhere safe.' : 'Passwords cannot be reset yet.'}</p>
              </div>
              {join.error && <ErrorNote error={join.error} />}
              <Button type="submit" className="min-h-12" busy={busy}>{mode === 'new' ? 'Create account' : 'Sign in'}</Button>
            </form>
            <p className="mt-3 text-[15px] text-mute">{mode === 'new' ? 'Already have one?' : 'New here?'} <button type="button" className="min-h-11 font-semibold text-accent" onClick={() => pick(mode === 'new' ? 'back' : 'new')}>{mode === 'new' ? 'Sign in' : 'Create an account'}</button></p>
          </section>
        </div>
        <section aria-labelledby="look" className="border-t border-line pt-6">
          <h2 id="look" className="text-lg font-semibold">Or look around first</h2>
          <div className="mt-3 grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
            {(Object.entries(DEMOS) as [DemoId, (typeof DEMOS)[DemoId]][]).map(([id, d]) => (
              <button key={id} type="button" disabled={busy} onClick={() => look.mutate(id)} className="chip flex flex-col items-start rounded-2xl border border-line p-4 text-left disabled:opacity-60">
                <span className="block font-semibold">{`Open ${d.name}'s account`}</span>
                <span className="mt-1 block text-[15px] text-mute">{`Made-up learner. ${d.about}`}</span>
              </button>
            ))}
            <button type="button" disabled={busy} onClick={() => look.mutate(null)} className="chip flex flex-col items-start rounded-2xl border border-line p-4 text-left disabled:opacity-60">
              <span className="block font-semibold">Continue as a guest</span>
              <span className="mt-1 block text-[15px] text-mute">Start with your own goal. You can create an account later and keep everything.</span>
            </button>
          </div>
          {look.error && <div className="mt-3"><ErrorNote error={look.error} /></div>}
        </section>
      </main>
    </>
  );
}
