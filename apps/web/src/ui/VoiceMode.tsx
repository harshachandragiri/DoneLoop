import { useEffect, useRef, useState } from 'react';
import { Link } from 'react-router';
import { useAssist } from '../assist.tsx';
import { hush, speak, useRecorder } from '../speech.ts';
import { Choices, Preview } from './Assistant.tsx';
import { Button, Icon } from './kit.tsx';

const LEAVE = /^(stop listening|(stop|close|exit|end|leave) voice( mode)?|bye|goodbye|good bye|bas|बस|बंद करो|band karo)[.!।\s]*$/i;
/** Long answers stay on the screen. Only the start is spoken, up to the end of a sentence. */
function brief(text: string) {
  const t = text.replace(/\s+/g, ' ').trim();
  if (t.length <= 420) return t;
  const cut = t.slice(0, 420);
  const end = Math.max(cut.lastIndexOf('. '), cut.lastIndexOf('। '), cut.lastIndexOf('? '));
  return end > 80 ? cut.slice(0, end + 1) : `${cut.slice(0, cut.lastIndexOf(' '))}.`;
}

/** Talk hands-free: it listens until you pause, acts or asks, answers aloud, then listens again. */
export function VoiceMode() {
  const { send, accept, dismiss, messages, setVoice, setChat } = useAssist();
  const [phase, setPhase] = useState<'listening' | 'working' | 'speaking' | 'paused'>('listening');
  const [heard, setHeard] = useState('');
  const [quiet, setQuiet] = useState(false);
  // The recorder and the voice finish later, so they need the newest `send`, which knows the open preview.
  const latest = useRef(send);
  latest.current = send;
  const turn = useRef(0);
  const [from] = useState(() => messages.at(-1)?.id ?? 0);

  const recorder = useRecorder(() => {}, (text) => void handle(text));
  const listen = () => {
    turn.current++;
    hush();
    setPhase('listening');
    void recorder.start();
  };
  async function handle(text: string) {
    if (!text) return setPhase('paused');
    setHeard(text);
    if (LEAVE.test(text)) return setVoice(false);
    const mine = ++turn.current;
    setPhase('working');
    const reply = await latest.current(text.slice(0, 600), true);
    if (mine !== turn.current) return;
    setPhase('speaking');
    setQuiet(false);
    await speak(brief(reply)).catch(() => mine === turn.current && setQuiet(true));
    if (mine === turn.current) listen();
  }
  const first = useRef(listen);
  useEffect(() => {
    // Waits a moment, so a quick unmount never opens the microphone twice.
    const t = setTimeout(() => first.current(), 50);
    return () => {
      clearTimeout(t);
      turn.current = -1e9;
      hush();
    };
  }, []);

  const last = messages.findLast((m) => m.from === 'assistant' && m.id > from);
  const live = last?.proposal && (last.state === 'open' || last.state === 'saving');
  const status = recorder.error && phase !== 'speaking' && phase !== 'working' ? recorder.error : { listening: recorder.state === 'writing' ? 'Writing down what you said' : recorder.state === 'recording' ? 'Listening. Pause when you finish' : 'Starting the microphone', working: 'Looking into it', speaking: 'Speaking. Tap to interrupt', paused: 'Tap the microphone when you want to talk' }[phase];
  const act = () => (phase === 'listening' && recorder.state === 'recording' ? recorder.stop() : listen());
  const blocked = phase === 'working' || recorder.state === 'writing' || recorder.state === 'starting';
  return (
    <section aria-label="Voice mode" className="fixed inset-x-3 bottom-[calc(max(0.75rem,env(safe-area-inset-bottom))+5.25rem)] z-20 mx-auto max-h-[62dvh] max-w-[620px] overflow-y-auto rounded-3xl border border-line bg-solid p-4 shadow-2xl sm:p-5 lg:bottom-6 lg:left-[92px] print:hidden">
      <div className="flex items-center gap-4">
        <button
          type="button" onClick={act} disabled={blocked} aria-label={phase === 'listening' && recorder.state === 'recording' ? 'I have finished speaking' : phase === 'speaking' ? 'Interrupt and speak' : 'Speak'}
          style={recorder.state === 'recording' ? { boxShadow: `0 0 0 ${4 + recorder.level * 14}px var(--tint)` } : undefined}
          className={`grid size-16 shrink-0 place-items-center rounded-full bg-accent text-on-accent transition-shadow ${blocked ? 'animate-pulse' : ''}`}
        >
          <Icon name={phase === 'speaking' ? 'sound' : 'mic'} size={28} />
        </button>
        <div className="min-w-0 flex-1">
          <p role="status" className="font-semibold">{status}</p>
          <p className="truncate text-[15px] text-mute">{heard ? `You said: ${heard}` : 'Try “open my progress” or “what should I do next?”'}</p>
        </div>
        <button type="button" aria-label="End voice mode" className="grid size-11 shrink-0 place-items-center self-start rounded-xl border border-line bg-well" onClick={() => setVoice(false)}><Icon name="close" /></button>
      </div>
      {last && (
        <div className="mt-4 flex flex-col items-start gap-3 border-t border-line pt-4">
          <p className={`text-lg leading-snug ${last.failed ? 'text-bad' : ''}`}>{last.text}</p>
          <Choices m={last} />
          {live && last.proposal!.kind !== 'open' && <Preview m={last} />}
          {live && last.proposal!.kind === 'open' && <div className="flex gap-2"><Button onClick={() => void accept(last)}>Yes, open it</Button><Button kind="secondary" onClick={() => dismiss(last)}>No</Button></div>}
          {!last.proposal && last.links && last.links.length > 0 && <div className="flex flex-wrap gap-2">{last.links.map((l) => <Link key={l.to} to={l.to} className="chip inline-flex min-h-11 items-center rounded-xl border border-line px-3.5 font-semibold text-accent">{`Open ${l.label}`}</Link>)}</div>}
          {quiet && <p className="text-sm text-mute">The voice is not available right now, so read the answer here.</p>}
          <button type="button" className="min-h-11 font-semibold text-accent" onClick={() => { setVoice(false); setChat(true); }}>See it in the chat</button>
        </div>
      )}
    </section>
  );
}
