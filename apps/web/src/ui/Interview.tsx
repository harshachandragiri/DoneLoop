import { FIRST_ANSWER, WRAP_FROM, type Check, type Topic } from '@doneloop/shared';
import type { ExcalidrawImperativeAPI } from '@excalidraw/excalidraw/types';
import { useMutation } from '@tanstack/react-query';
import { lazy, Suspense, useEffect, useRef, useState } from 'react';
import { api } from '../api.ts';
import { useAssist } from '../assist.tsx';
import { hush, speak, useRecorder } from '../speech.ts';
import { Button, ErrorNote, Icon, Panel, Skeleton } from './kit.tsx';
import { ReadAloud } from './Voice.tsx';

// The board is large, so it loads only here.
const Board = lazy(() => {
  Object.assign(window, { EXCALIDRAW_ASSET_PATH: '/board/' });
  return import('./Board.tsx');
});

/** Seconds to stop an answer from being sent by itself. */
const GRACE = 5;
/** People stop to think when they explain, so this waits longer than a short command does. */
const THINKING = { pause: 2.6, patience: 20 };
type Phase = 'off' | 'speaking' | 'listening' | 'ready' | 'paused';

/** An interview with the AI student. By voice it asks aloud, listens until they finish, and goes on by itself. Typing always works too. */
export function Interview({ check, topic, onSaved }: { check: Check; topic: Topic; onSaved: (c: Check) => void }) {
  const { setVoice } = useAssist();
  const [text, setText] = useState('');
  const [spoken, setSpoken] = useState(false);
  const [phase, setPhase] = useState<Phase>('off');
  const [left, setLeft] = useState(GRACE);
  const [drawing, setDrawing] = useState(false);
  const [open, setOpen] = useState(false);
  /** Beside the question: the board, or what was said so far. On a phone it takes the place of the question. */
  const [side, setSide] = useState<'board' | 'said' | null>(() => (matchMedia('(min-width: 64rem)').matches ? 'board' : null));
  const [began, setBegan] = useState<number | null>(null);
  const room = useRef<HTMLDivElement>(null);
  const board = useRef<ExcalidrawImperativeAPI | null>(null);
  const heading = useRef<HTMLHeadingElement>(null);
  const turn = useRef(0);
  const now = useRef(text);
  now.current = text;
  const given = check.turns.filter((t) => t.from === 'you').length;
  const last = check.asks === 'apply';
  const number = last ? `Last question` : `Question ${given + 1}`;
  const least = given ? 2 : FIRST_ANSWER;
  /** Send was pressed while the microphone was on, so it goes out as soon as the words are written. */
  const [sending, setSending] = useState(false);
  const hurry = useRef(false);
  const hold = (on: boolean) => {
    hurry.current = on;
    setSending(on);
  };
  const opening = `Explain ${topic.title} to me, as if I have never heard of it. What is it, why does it matter, and can you give me one real example?`;
  const question = (c: Check) => (c.turns.at(-1)?.from === 'student' ? c.turns.at(-1)!.text : opening);

  const add = (t: string) => {
    setSpoken(true);
    setText((old) => `${old.trim()} ${t}`.trim());
  };
  const recorder = useRecorder(add, (heard) => {
    if (!heard && !hurry.current) return setPhase((p) => (p === 'listening' ? 'paused' : p));
    // The last words can arrive a moment before the box shows them.
    setTimeout(() => {
      const asked = hurry.current;
      hold(false);
      if (now.current.trim().length < least) return setPhase((p) => (p === 'off' ? p : 'paused'));
      if (asked) return go.current();
      setLeft(GRACE);
      setPhase((p) => (p === 'listening' ? 'ready' : p));
    }, 60);
  }, undefined, THINKING);
  const listen = () => {
    turn.current++;
    hush();
    setPhase('listening');
    void recorder.start();
  };
  const ask = async (c: Check) => {
    const mine = ++turn.current;
    setPhase('speaking');
    // Without a voice the question is still on the screen, so it goes on to listen.
    await speak(question(c)).catch(() => {});
    if (mine === turn.current) listen();
  };
  /** Back to typing. What was said so far stays in the box. */
  const quiet = () => {
    hold(false);
    turn.current++;
    hush();
    setPhase('off');
    recorder.stop();
  };
  useEffect(() => () => {
    turn.current = -1e9;
    hush();
  }, []);

  // While the room is open, the page behind it cannot be reached or scrolled.
  useEffect(() => {
    if (!open) return;
    const behind: Element[] = [];
    for (let e: Element | null = room.current; e?.parentElement && e !== document.body; e = e.parentElement) for (const s of e.parentElement.children) if (s !== e && !s.hasAttribute('inert')) behind.push(s);
    behind.forEach((e) => e.setAttribute('inert', ''));
    document.documentElement.style.overflow = 'hidden';
    heading.current?.focus();
    return () => {
      behind.forEach((e) => e.removeAttribute('inert'));
      document.documentElement.style.overflow = '';
    };
  }, [open]);

  const send = useMutation({
    mutationFn: async (wrap?: boolean) => {
      const drawn = last && board.current ? await (await import('./Board.tsx')).snapshot(board.current) : undefined;
      return api.talk(check.id, { text: text.trim(), spoken, ...(drawn && { drawing: drawn }), ...(wrap && { wrap }) });
    },
    onSuccess: (c) => {
      const live = phase !== 'off';
      onSaved(c);
      setText('');
      setSpoken(false);
      if (c.status !== 'talk') return;
      if (live) void ask(c);
      // Someone who spoke hears the next question. Someone who typed reads it.
      else {
        heading.current?.focus();
        if (spoken) speak(question(c)).catch(() => {});
      }
    },
    onError: () => setPhase((p) => (p === 'off' ? p : 'paused')),
  });
  const go = useRef(() => {});
  go.current = () => send.mutate(false);
  const submit = () => {
    if (recorder.state !== 'idle') {
      hold(true);
      return recorder.stop();
    }
    turn.current++;
    hush();
    send.mutate(false);
  };
  useEffect(() => {
    if (phase !== 'ready' || send.isPending) return;
    if (left <= 0) return go.current();
    const t = setTimeout(() => setLeft((n) => n - 1), 1000);
    return () => clearTimeout(t);
  }, [phase, left, send.isPending]);

  const live = phase !== 'off';
  const recording = recorder.state === 'recording';
  const status = send.isPending ? (last ? 'Looking for each idea in your words' : 'Thinking about your answer')
    : phase === 'speaking' ? 'Asking you'
      : phase === 'listening' ? (recording ? 'Listening. Take your time' : recorder.state === 'writing' ? 'Writing down what you said' : 'Starting the microphone')
        : phase === 'ready' ? `Sending in ${left}. Tap the microphone to say more`
          : phase === 'paused' ? (recorder.error ?? (text.trim() ? (text.trim().length < least ? 'Say a little more' : 'Say more, or send it') : 'I did not hear you. Tap to answer')) : 'Type your answer';
  const blocked = send.isPending || recorder.state === 'writing' || recorder.state === 'starting';
  const enter = (voice: boolean) => {
    setOpen(true);
    setBegan((t) => t ?? Date.now());
    if (side === 'board') setDrawing(true);
    setVoice(false);
    if (voice) void ask(check);
  };
  const show = (what: 'board' | 'said') => {
    if (what === 'board') setDrawing(true);
    setSide((s) => (s === what ? null : what));
  };
  const title = last ? 'Now use it in a real situation' : 'Interview with your AI student';
  return (
    <>
      <Panel aria-label="Interview" className="max-w-[860px]">
        <p className="text-sm text-mute">{number}</p>
        <h2 className="mt-1 text-[21px] leading-snug font-semibold">Interview with your AI student</h2>
        <p className="mt-2 max-w-[62ch] text-mute">You explain {topic.title}, put a mistake right, answer questions about the ideas that are not clear yet, then use it in a real situation. A drawing board is there if you want to show something.</p>
        <ul className="mt-3 list-disc pl-5 text-[15px] text-mute">
          <li className="py-0.5">Any Indian language, English or a mix. Your ideas count, not your grammar or accent.</li>
          <li className="py-0.5">There is no fixed number of questions. Clear answers make it shorter, and “I don’t know” is fine.</li>
          <li className="py-0.5">By voice it asks aloud, listens, and goes on by itself. You can switch to typing at any time.</li>
        </ul>
        <div className="mt-5 flex flex-wrap gap-3">
          <Button onClick={() => enter(true)}><Icon name="mic" />{check.turns.length ? 'Continue by voice' : 'Start by voice'}</Button>
          <Button kind="secondary" onClick={() => enter(false)}>{check.turns.length ? 'Continue by typing' : 'Start by typing'}</Button>
        </div>
      </Panel>
      {/* Stays in place after leaving, so a drawing and a half-written answer are still there on return. */}
      <div ref={room} role="dialog" aria-modal="true" aria-label="Interview room" className={open ? 'fixed inset-0 z-30 flex flex-col bg-bg text-ink' : 'hidden'}>
        <header className="flex shrink-0 items-center gap-3 border-b border-line bg-solid px-4 py-2.5 sm:px-6">
          <div className="min-w-0 flex-1">
            <p className="truncate font-semibold">{topic.title}</p>
            <p className="text-sm text-mute">{number}{began && <Clock from={began} />}</p>
          </div>
          {([['said', 'chat', 'Transcript'], ['board', 'pen', 'Board']] as const).map(([k, icon, label]) => (
            <button key={k} type="button" aria-pressed={side === k} aria-label={label} onClick={() => show(k)} className="inline-flex min-h-11 min-w-11 items-center justify-center gap-2 rounded-xl border border-line bg-well px-3 text-[15px] font-semibold aria-pressed:border-accent aria-pressed:bg-tint"><Icon name={icon} size={18} /><span className="hidden sm:inline">{label}</span></button>
          ))}
          <button type="button" className="min-h-11 rounded-xl px-3 text-[15px] font-semibold text-bad" onClick={() => { quiet(); setOpen(false); }}>Leave</button>
        </header>
        <div className="flex min-h-0 flex-1">
          <section aria-label="Question" className={`min-w-0 flex-1 overflow-y-auto ${side ? 'hidden lg:block' : ''}`}>
            <div className="mx-auto flex min-h-full max-w-[760px] flex-col justify-center gap-5 px-5 py-6 sm:px-8">
              <div className="flex items-center gap-4">
                <span className={`grid size-12 shrink-0 place-items-center rounded-full ${phase === 'listening' ? 'bg-ok-tint text-ok' : 'bg-tint text-accent'}`}><Icon name={phase === 'listening' ? 'mic' : 'person'} size={24} /></span>
                <div className="min-w-0 flex-1">
                  <h2 ref={heading} tabIndex={-1} className="font-semibold outline-none">{title}</h2>
                  <p className="text-sm text-mute">{phase === 'listening' ? 'Your turn' : 'AI student. It can get something wrong, so put it right'}</p>
                </div>
              </div>
              <p key={check.turns.length} className={`arrive leading-snug font-medium break-words whitespace-pre-wrap ${question(check).length > 260 ? 'text-lg sm:text-xl' : 'text-xl sm:text-2xl'} ${send.isPending ? 'opacity-50' : ''}`}>{question(check)}</p>
              {!live && <ReadAloud key={`r${check.turns.length}`} text={question(check)} className="flex self-start" />}
              <label className="flex flex-col gap-1.5 text-sm font-semibold text-mute">
                Your answer
                <textarea
                  className="min-h-36 w-full rounded-2xl border border-line bg-solid px-4 py-3 text-base font-normal text-ink" maxLength={6000} value={text} placeholder={live ? 'Your words appear here. You can correct them.' : 'Type here'} disabled={send.isPending}
                  onFocus={() => phase === 'ready' && setPhase('paused')} onChange={(e) => setText(e.target.value)}
                />
              </label>
              {send.error && <ErrorNote error={send.error} />}
            </div>
          </section>
          <aside aria-label={side === 'said' ? 'Transcript' : 'Drawing board'} className={`min-w-0 flex-1 flex-col border-line bg-solid lg:max-w-[50%] lg:border-l ${side ? 'flex' : 'hidden'}`}>
            {side === 'said' && (
              <ol aria-label="What was said" className="flex min-h-0 flex-1 flex-col gap-3 overflow-y-auto p-4 sm:p-6" ref={(el) => { if (el) el.scrollTop = el.scrollHeight; }}>
                {/* The question being answered is in the centre. It joins the transcript with its answer. */}
                {!check.turns.length && <li className="text-mute">Nothing yet. Each question comes here once you have answered it.</li>}
                {[{ from: 'student' as const, text: opening }, ...check.turns].slice(0, -1).map((t, i) => (
                  <li key={i} className={`max-w-[92%] rounded-2xl px-4 py-3 ${t.from === 'you' ? 'self-end bg-tint' : 'border border-line bg-well'}`}>
                    <span className="block text-sm text-mute">{t.from === 'you' ? 'You' : 'AI student'}</span>
                    <span className="block break-words whitespace-pre-wrap">{t.text}</span>
                  </li>
                ))}
              </ol>
            )}
            <div className={side === 'board' ? 'flex min-h-0 flex-1 flex-col gap-3 p-3 sm:p-4' : 'hidden'}>
              <p className="shrink-0 text-[15px] text-mute">{last && check.draw ? `You could draw: ${check.draw.replace(/\.$/, '')}.` : 'Draw boxes, arrows or a flow while you explain.'} It goes with your last answer. It can raise your mark and never lowers it.</p>
              {drawing && <div className="min-h-0 flex-1"><Suspense fallback={<Skeleton className="h-full" />}><Board onReady={(b) => { board.current = b; }} /></Suspense></div>}
            </div>
          </aside>
        </div>
        <footer className="flex shrink-0 flex-wrap items-center justify-center gap-x-5 gap-y-3 border-t border-line bg-solid px-4 pt-3 pb-[max(0.75rem,env(safe-area-inset-bottom))] sm:px-6">
          <div className="flex min-w-0 flex-[1_1_100%] items-center gap-3 sm:flex-1">
            {live && <Wave level={recording ? recorder.level : 0} at={recorder.seconds} mode={recording ? 'you' : phase === 'speaking' ? 'ai' : 'still'} />}
            <p role="status" className="min-w-0 text-[15px] font-semibold">{status}{recording && <span aria-hidden="true" className="ml-2 font-normal text-mute tabular-nums">{clock(recorder.seconds)}</span>}</p>
          </div>
          {live && (
            <button
              type="button" disabled={blocked} onClick={() => (recording ? recorder.stop() : listen())} aria-label={recording ? 'I have finished speaking' : phase === 'speaking' ? 'Answer now' : 'Speak'}
              style={recording ? { boxShadow: `0 0 0 ${3 + recorder.level * 12}px var(--ok-tint)` } : undefined}
              className={`grid size-14 shrink-0 place-items-center rounded-full text-on-accent disabled:opacity-60 ${recording ? 'bg-ok' : 'bg-accent'}`}
            >
              <Icon name={recording ? 'stop' : 'mic'} size={24} />
            </button>
          )}
          <div className="flex flex-wrap items-center justify-end gap-2 sm:flex-1">
            {phase === 'ready' && !send.isPending && <Button kind="secondary" onClick={() => setPhase('paused')}>Wait</Button>}
            {phase !== 'ready' && <Button kind="secondary" disabled={send.isPending || (!live && blocked)} onClick={() => (live ? quiet() : text.trim() ? listen() : void ask(check))}>{live ? 'Type instead' : 'Answer by voice'}</Button>}
            {!last && given >= WRAP_FROM && <Button kind="secondary" disabled={blocked || recording || text.trim().length < least} onClick={() => { turn.current++; hush(); send.mutate(true); }}>Send, then last question</Button>}
            <Button busy={send.isPending || sending} disabled={recorder.state === 'starting' || (recorder.state === 'idle' && text.trim().length < least)} onClick={submit}>{last ? 'Finish' : 'Send'}</Button>
          </div>
        </footer>
      </div>
    </>
  );
}

const clock = (s: number) => `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
/** Time in the room. */
function Clock({ from }: { from: number }) {
  const [now, setNow] = useState(from);
  useEffect(() => {
    const t = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(t);
  }, []);
  return <span className="tabular-nums">{`, ${clock(Math.floor((now - from) / 1000))}`}</span>;
}

const BARS = 24;
/** Real loudness while you speak. While the voice plays, a steady movement. */
function Wave({ level, at, mode }: { level: number; at: number; mode: 'you' | 'ai' | 'still' }) {
  const [past, setPast] = useState<number[]>(() => Array(BARS).fill(0));
  useEffect(() => setPast((p) => (mode === 'you' ? [...p.slice(1), level] : Array(BARS).fill(0))), [level, at, mode]);
  return (
    <span aria-hidden="true" className={`flex h-9 shrink-0 items-center gap-[3px] ${mode === 'you' ? 'text-ok' : 'text-accent'}`}>
      {past.map((v, i) => <span key={i} className={`w-[3px] rounded-full bg-current ${mode === 'ai' ? 'talk' : ''} ${mode === 'still' ? 'opacity-40' : ''}`} style={{ height: `${Math.max(10, Math.min(100, v * 130))}%`, animationDelay: `${(i * 137) % 900}ms` }} />)}
    </span>
  );
}
