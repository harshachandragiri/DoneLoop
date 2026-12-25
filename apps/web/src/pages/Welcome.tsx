import { DEMOS, type DemoId } from '@doneloop/shared';
import { useMutation, useQuery } from '@tanstack/react-query';
import { useEffect, useRef, useState, type FormEvent } from 'react';
import { api } from '../api.ts';
import { timezone } from '../format.ts';
import { Button, ErrorNote, Icon } from '../ui/kit.tsx';
import { Terrain } from '../ui/Terrain.tsx';

/** A full reload drops everything cached for whoever was here before. */
/** Someone sent here to review a check goes on to that page once they are signed in. */
const landing = () => (window.location.pathname.startsWith('/review/') ? window.location.pathname : '/');
const enter = () => window.location.assign('/');
const FIELD = 'h-12 w-full rounded-xl border border-line bg-well px-4 font-normal';

const SKILLS = ['SQL and data analysis', 'Python programming', 'Machine learning', 'English for job interviews', 'GST and accounting', 'Class 12 physics', 'Indian polity for UPSC', 'Digital marketing'];
const AGENTS = [
  ['Plan with you', 'Say your goal, deadline and daily time. You get topics in order and a day-by-day schedule, or an honest answer that it does not fit.'],
  ['Explain and answer', 'Ask about a topic or your own notes, by voice or text. Answers from your notes show the page they came from.'],
  ['Test you out loud', 'Answer a short quiz, then teach the topic to an AI student. A second AI model double-checks what you explained.'],
  ['Adjust the plan', 'Missed a day or failed a check? See the new plan first. It changes only when you say yes.'],
] as const;

export function Welcome() {
  const [mode, setMode] = useState<'new' | 'back'>('new');
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [shown, setShown] = useState(false);
  const now = useQuery({ queryKey: ['current'], queryFn: api.current }).data;
  const mine = now?.email ? now : null;
  /** Work made in this browser before accounts were needed. */
  const waiting = now && !now.email && !now.sample;
  const [want, setWant] = useState<{ way: 'talk' | 'form'; say?: string } | null>(null);
  const nameBox = useRef<HTMLInputElement>(null);
  const emailBox = useRef<HTMLInputElement>(null);
  /** Opens the page that makes a plan. Someone who already has one makes the new one next to it, and it is replaced only at the end. */
  const start = async (v: { way: 'talk' | 'form'; say?: string }) => `${(await api.goal()) ? '/plan?new=1&' : '/?'}${new URLSearchParams(v)}`;
  const join = useMutation({
    mutationFn: async () => {
      if (mode === 'back') await api.login({ email, password });
      else {
        // The new account belongs to this visitor, not to the sample learner they are looking at.
        if (now?.sample) await api.closeSample();
        await api.register({ email, password, displayName: name });
      }
      return want ? start(want) : landing();
    },
    onSuccess: (to) => window.location.assign(to),
  });
  const look = useMutation({
    mutationFn: async (who: DemoId) => {
      if (now?.sample) await api.closeSample();
      await api.openSample(timezone(), who);
    },
    onSuccess: enter,
  });
  const leave = useMutation({ mutationFn: api.logout, onSuccess: () => window.location.assign('/') });
  const go = useMutation({ mutationFn: start, onSuccess: (to) => window.location.assign(to) });
  /** Signed in, it opens the planner. Otherwise it asks for an account and remembers what was chosen. */
  const begin = (v: { way: 'talk' | 'form'; say?: string }) => {
    if (mine) return go.mutate(v);
    setWant(v);
    document.getElementById('join')?.scrollIntoView();
    (mode === 'new' ? nameBox : emailBox).current?.focus({ preventScroll: true });
  };
  useEffect(() => {
    document.title = 'Welcome | DoneLoop';
  }, []);
  const pick = (m: typeof mode) => {
    setMode(m);
    join.reset();
  };
  const busy = join.isPending || join.isSuccess || look.isPending || look.isSuccess || go.isPending || go.isSuccess || leave.isPending || leave.isSuccess;
  return (
    <>
      <Terrain />
      <main className="mx-auto flex w-full max-w-[1120px] flex-col gap-16 p-5 pb-16 sm:p-8 sm:pb-20">
        <div className="flex items-center justify-between gap-4">
          <p className="flex items-center gap-2.5 text-[21px] font-bold"><span className="text-accent"><Icon name="vessel" size={26} /></span>DoneLoop</p>
          {mine || now?.sample ? <a href="/" className="inline-flex min-h-11 items-center rounded-xl border border-line bg-solid px-4 font-semibold">{mine ? 'Back to my work' : 'Back to the sample'}</a> : <a href="#join" onClick={() => pick('back')} className="inline-flex min-h-11 items-center rounded-xl border border-line bg-solid px-4 font-semibold">Sign in</a>}
        </div>
        <div className="grid items-center gap-x-14 gap-y-10 lg:grid-cols-[minmax(0,1.1fr)_minmax(0,1fr)]">
          <header>
            <h1 className="max-w-[13ch] text-[42px] leading-[1.02] font-bold tracking-[-0.02em] sm:text-[64px]">Learn any skill by talking.</h1>
            <p className="mt-5 max-w-[48ch] text-lg text-mute">DoneLoop is a voice-first learning platform. Its AI agents plan your days, explain each topic, question you like an examiner and change the plan when life gets in the way. Speak any of ten Indian languages, English or a mix. Replies are in English.</p>
            <div className="mt-7 flex flex-wrap gap-3">
              <Button className="min-h-13 px-6! text-base!" busy={busy} onClick={() => begin({ way: 'talk' })}><Icon name="mic" />Plan by talking</Button>
              <Button kind="secondary" className="min-h-13 px-6! text-base!" busy={busy} onClick={() => begin({ way: 'form' })}><Icon name="doc" size={18} />Fill in a form</Button>
            </div>
            <p className="mt-3 text-[15px] text-mute">{mine ? 'You are signed in, so it opens straight away.' : 'Free. You create an account first, so your plan is saved.'}</p>
            {go.error && <div className="mt-3"><ErrorNote error={go.error} /></div>}
          </header>
          <figure className="glass m-0 flex flex-col gap-4 p-5 sm:p-6">
            <figcaption className="text-sm text-mute">An example conversation</figcaption>
            <p lang="te" className="max-w-[88%] self-end rounded-2xl rounded-br-md bg-accent px-4 py-3 text-lg leading-relaxed font-medium text-on-accent">నాకు 6 వారాల్లో SQL నేర్చుకోవాలి, రోజుకు 1 గంట</p>
            <p className="font-medium">What is your level right now?</p>
            <p className="self-end rounded-2xl rounded-br-md bg-accent px-4 py-3 text-lg font-medium text-on-accent">Complete beginner</p>
            <div className="rounded-2xl border border-accent p-4">
              <p className="font-semibold">Learn SQL</p>
              <dl className="mt-2 grid grid-cols-2 gap-3">
                <div className="col-span-2"><dt className="text-sm text-mute">Your level</dt><dd className="font-medium">Complete beginner</dd></div>
                <div><dt className="text-sm text-mute">Time per day</dt><dd className="font-medium">1 h</dd></div>
                <div><dt className="text-sm text-mute">Finish in</dt><dd className="font-medium">6 weeks</dd></div>
              </dl>
              <p className="mt-3 text-sm text-mute">Nothing changes until you say yes.</p>
            </div>
            <p className="self-end rounded-2xl rounded-br-md bg-accent px-4 py-3 text-lg font-medium text-on-accent">OK</p>
            <p className="font-medium">Your plan is ready. Shall I schedule it?</p>
          </figure>
        </div>
        <section aria-labelledby="learn">
          <h2 id="learn" className="text-2xl font-bold sm:text-3xl">What do you want to learn?</h2>
          <p className="mt-2 max-w-[60ch] text-mute">Anything you can explain in your own words. Pick one to start, or say your own.</p>
          <div className="mt-5 flex flex-wrap gap-2.5">
            {SKILLS.map((k) => <button key={k} type="button" disabled={busy} className="chip min-h-12 rounded-xl border border-line bg-solid px-4 text-base font-semibold disabled:opacity-60" onClick={() => begin({ way: 'talk', say: `I want to learn ${k.replace(/^(Machine|Digital|Class)/, (w) => w.toLowerCase())}` })}>{k}</button>)}
          </div>
        </section>
        <section aria-labelledby="how">
          <h2 id="how" className="text-2xl font-bold sm:text-3xl">What the agents do for you</h2>
          <ol className="mt-5 grid gap-x-10 gap-y-7 sm:grid-cols-2 lg:grid-cols-4">
            {AGENTS.map(([title, text], i) => (
              <li key={title} className="border-t-2 border-accent pt-4">
                <h3 className="text-lg font-semibold">{`${i + 1}. ${title}`}</h3>
                <p className="mt-1.5 text-mute">{text}</p>
              </li>
            ))}
          </ol>
        </section>
        <div className="grid items-start gap-x-14 gap-y-8 lg:grid-cols-[minmax(0,1fr)_minmax(340px,420px)]">
          <div>
            <h2 className="max-w-[16ch] text-[32px] leading-[1.08] font-bold sm:text-[40px]">Finish a topic only when you can prove it.</h2>
            <p className="mt-4 max-w-[46ch] text-lg text-mute">Watching a video does not finish a topic here. You pass a short quiz and explain it back aloud. An account keeps your work on every device.</p>
          </div>
          <section aria-labelledby="join" className="glass p-5 sm:p-6">
            {mine ? (
              <>
                <h2 id="join" className="scroll-mt-10 text-xl font-semibold">{`Signed in as ${mine.displayName}`}</h2>
                <p className="mt-1 mb-4 break-words text-mute">{mine.email}</p>
                <div className="flex flex-wrap gap-3">
                  <Button busy={busy} onClick={enter}>Open my work</Button>
                  <Button kind="secondary" busy={busy} onClick={() => leave.mutate()}>Log out</Button>
                </div>
                {leave.error && <div className="mt-3"><ErrorNote error={leave.error} /></div>}
              </>
            ) : (
              <>
              <h2 id="join" className="scroll-mt-10 text-xl font-semibold">{mode === 'new' ? 'Create your account' : 'Sign in'}</h2>
              {want && <p role="status" className="mt-1 text-[15px] text-mute">{mode === 'new' ? 'Create an account, and your plan starts right after.' : 'Sign in, and your plan starts right after.'}</p>}
                {waiting && <p className="mt-1 text-[15px] text-mute">{mode === 'new' ? 'The work already in this browser comes with you.' : 'Work already in this browser stays behind. To keep it, create an account instead.'}</p>}
              <form className="mt-4 flex flex-col gap-3.5" onSubmit={(e: FormEvent) => { e.preventDefault(); join.mutate(); }}>
                {mode === 'new' && <label className="flex flex-col gap-1.5 font-medium">Name<input ref={nameBox} className={FIELD} value={name} maxLength={60} required autoComplete="name" onChange={(e) => setName(e.target.value)} /></label>}
                <label className="flex flex-col gap-1.5 font-medium">Email<input ref={emailBox} className={FIELD} type="email" value={email} maxLength={200} required autoComplete="email" onChange={(e) => setEmail(e.target.value)} /></label>
                <div className="flex flex-col gap-1.5">
                  <span className="flex items-end justify-between"><label htmlFor="password" className="font-medium">Password</label><button type="button" className="text-sm font-semibold text-accent" aria-pressed={shown} onClick={() => setShown(!shown)}>{shown ? 'Hide' : 'Show'}</button></span>
                  <input id="password" className={FIELD} type={shown ? 'text' : 'password'} value={password} minLength={mode === 'new' ? 10 : 1} maxLength={200} required autoComplete={mode === 'new' ? 'new-password' : 'current-password'} aria-describedby="password-hint" onChange={(e) => setPassword(e.target.value)} />
                  <p id="password-hint" className="text-sm text-mute">{mode === 'new' ? 'At least 10 characters. It cannot be reset yet, so save it somewhere safe.' : 'Passwords cannot be reset yet.'}</p>
                </div>
                {join.error && <ErrorNote error={join.error} />}
                <Button type="submit" className="min-h-12" busy={busy}>{mode === 'new' ? 'Create account' : 'Sign in'}</Button>
              </form>
              <p className="mt-3 text-[15px] text-mute">{mode === 'new' ? 'Already have one?' : 'New here?'} <button type="button" className="min-h-11 font-semibold text-accent" onClick={() => pick(mode === 'new' ? 'back' : 'new')}>{mode === 'new' ? 'Sign in' : 'Create an account'}</button></p>
              </>
            )}
          </section>
        </div>
        <section aria-labelledby="look" className="border-t border-line pt-6">
          <h2 id="look" className="text-lg font-semibold">Or look around first</h2>
          <p className="mt-1 text-mute">Made-up learners with study, checks and documents. No account needed, and nothing you do there is kept.</p>
          <div className="mt-3 grid gap-3 sm:grid-cols-3">
            {(Object.entries(DEMOS) as [DemoId, (typeof DEMOS)[DemoId]][]).map(([id, d]) => (
              <button key={id} type="button" disabled={busy} onClick={() => look.mutate(id)} className="chip flex flex-col items-start rounded-2xl border border-line p-4 text-left disabled:opacity-60">
                <span className="block font-semibold">{`Open ${d.name}'s account`}</span>
                <span className="mt-1 block text-[15px] text-mute">{`Made-up learner. ${d.about}`}</span>
              </button>
            ))}
          </div>
          {look.error && <div className="mt-3"><ErrorNote error={look.error} /></div>}
        </section>
      </main>
    </>
  );
}
